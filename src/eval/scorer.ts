/**
 * Automated accuracy scorer for the synthetic site-visit eval suite.
 *
 * Ground truth is keyed by "<segment name> > <item title>" (human-readable, checklist-agnostic) and
 * resolved to Reonic UUIDs here. Each scored unit is one Radio / Checkbox / Freetext item or one
 * Image *slot* (ImagePart). Metrics:
 *  - precision: of the units the pipeline answered, how many were right (answering an
 *    expected-empty unit counts as a wrong answer)
 *  - recall: of the units that have a true answer, how many the pipeline answered correctly
 *  - hallucinationRate: expected-empty units (never discussed / no photo) that the pipeline filled
 *  - conflictRecall, flagRecall, speakerRoleAccuracy, trap checks (Trap 1-4, UUID fidelity, verbatim quotes)
 */
import type { Checklist, ChecklistItem } from "@/types/checklist.types";
import type { CopilotRunResult, FilledItemResult, ItemStatus, PlannerFlag } from "@/types/copilot";
import type { PhotoInput, SpeakerRoleAssignment, TranscriptInput } from "@/lib/pipeline/types";

export interface GroundTruthItem {
  /** Where in the transcript the answer comes from (documentation only). */
  src?: string;
  /** Ambiguous: reported but not scored. */
  lenient?: boolean;
  /** No answer exists: the pipeline must return status "missing". */
  missing?: boolean;
  /** An unresolved photo-vs-speech contradiction is planted here: status must be "conflict". */
  conflict?: boolean;
  /** Restricts the acceptable statuses for an answered item (default filled/conflict/verified). */
  status?: ItemStatus[];
  /** Acceptable Radio option texts. */
  radio?: string[];
  /** Exact set of Checkbox part texts that must be ticked. */
  checkbox?: string[];
  /** Per-part expectation (true = ticked, false = not ticked); other parts unscored. */
  checkboxParts?: Record<string, boolean>;
  /** Freetext: every group must match; a group matches when ANY of its tokens occurs. */
  freetext?: string[][];
  /** Image: ImagePart title -> acceptable photo id fragments ([] = slot must stay empty). */
  image?: Record<string, string[]>;
}

export interface GroundTruth {
  visitId: string;
  speakerRoles: Record<string, SpeakerRoleAssignment["role"]>;
  expectedFlags: PlannerFlag["category"][];
  optionalFlags?: PlannerFlag["category"][];
  items: Record<string, GroundTruthItem>;
}

export type FieldCategory = "Radio" | "Checkbox" | "Freetext" | "Image slots";

export interface UnitScore {
  key: string;
  itemId: string;
  category: FieldCategory;
  /** Ground truth has a real answer for this unit. */
  expectedAnswer: boolean;
  /** Pipeline gave an answer (non-missing status / non-empty slot). */
  predictedAnswer: boolean;
  correct: boolean;
  expected: string;
  got: string;
}

export interface TrapCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface VisitScore {
  visitId: string;
  label: string;
  precision: number;
  recall: number;
  fillRate: number;
  hallucinationRate: number;
  conflictRecall: number | null;
  flagRecall: number;
  speakerRoleAccuracy: number;
  trapPassRate: number;
  overall: number;
  counts: {
    unitsScored: number;
    answered: number;
    answeredCorrect: number;
    expectedAnswers: number;
    expectedAnswersCorrect: number;
    expectedEmpty: number;
    hallucinated: number;
    lenientSkipped: number;
  };
  fieldAccuracy: { category: FieldCategory; accuracy: number; samples: number; correct: number }[];
  conflicts: { expected: string[]; detected: string[]; missed: string[]; extra: string[] };
  flags: { expected: string[]; produced: string[]; missed: string[]; unexpected: string[] };
  speakerRoles: { speaker: string; expected: string; got: string; correct: boolean }[];
  traps: TrapCheck[];
  units: UnitScore[];
  errors: string[];
}

// --- helpers

const ANSWERED: ItemStatus[] = ["filled", "conflict", "verified"];

function walkItems(checklist: Checklist) {
  const out: { item: ChecklistItem; segmentName: string; blockName: string }[] = [];
  for (const block of checklist.blocks) {
    for (const segment of block.segments) {
      for (const item of segment.items) out.push({ item, segmentName: segment.name, blockName: block.name });
    }
  }
  return out;
}

function itemTitle(item: ChecklistItem): string {
  return "title" in item ? item.title : "";
}

function partsOf(item: ChecklistItem): { id: string; label: string }[] {
  if (item.type === "Radio" || item.type === "Checkbox") return item.parts.map((p) => ({ id: p.id, label: p.text }));
  if (item.type === "Image") return item.parts.map((p) => ({ id: p.id, label: p.title }));
  return [];
}

function isAnswered(res: FilledItemResult | undefined): boolean {
  return Boolean(res && ANSWERED.includes(res.status));
}

function freetextMatches(value: string, groups: string[][]): boolean {
  const norm = value.toLowerCase();
  const compact = norm.replace(/[\s-]/g, "");
  return groups.every((group) =>
    group.some((tok) => {
      const t = tok.toLowerCase();
      return norm.includes(t) || compact.includes(t.replace(/[\s-]/g, ""));
    })
  );
}

function photoIdOf(url: string): string {
  const m = /Gemini_Generated_Image_([a-z0-9]+)/i.exec(url);
  return m ? m[1].slice(0, 6) : url.split("/").pop() ?? url;
}

function ratio(num: number, den: number, empty = 1): number {
  return den === 0 ? empty : num / den;
}

/** Normalisation shared with Stage 2's quote anchoring. */
function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// --- trap checks (structural guarantees that hold for any checklist)

export function runTrapChecks(params: {
  checklist: Checklist;
  result: CopilotRunResult;
  transcript?: TranscriptInput;
  photoInputs: PhotoInput[];
}): TrapCheck[] {
  const { checklist, result, transcript, photoInputs } = params;
  const all = walkItems(checklist);
  const byId = new Map(all.map((e) => [e.item.id, e.item]));
  const checks: TrapCheck[] = [];

  // Trap 1: macOS junk never reaches the result.
  const junkInputs = photoInputs.filter((p) => /__MACOSX|(^|\/)\._/.test(p.fileName.replace(/\\/g, "/")));
  const urlsInResult: string[] = [
    ...result.unassignedPhotos.map((p) => p.fileName),
    ...Object.values(result.items).flatMap((r) => [
      ...Object.values(r.imageParts ?? {}).flat(),
      ...r.evidence.flatMap((e) => (e.type === "photo" ? [e.fileName, e.fileUrl] : [])),
    ]),
  ];
  const leaked = urlsInResult.filter((u) => /__MACOSX|(^|\/)\._/.test(u));
  checks.push({
    name: "Trap 1: __MACOSX / ._ junk filtered",
    passed: leaked.length === 0,
    detail: `${junkInputs.length} junk inputs, ${leaked.length} leaked${leaked.length ? `: ${leaked.slice(0, 3).join(", ")}` : ""}`,
  });

  // Trap 2: UUID fidelity + sub-slot precision.
  const badIds: string[] = [];
  for (const [id, res] of Object.entries(result.items)) {
    const item = byId.get(id);
    if (!item) {
      badIds.push(`unknown item ${id}`);
      continue;
    }
    if (res.itemId !== id) badIds.push(`itemId mismatch ${id}`);
    const partIds = new Set(partsOf(item).map((p) => p.id));
    if (item.type === "Radio" && res.value !== undefined && (typeof res.value !== "string" || !partIds.has(res.value))) {
      badIds.push(`radio ${id} value not a part id`);
    }
    if (item.type === "Checkbox" && res.value !== undefined) {
      if (!Array.isArray(res.value) || res.value.some((v) => !partIds.has(v))) badIds.push(`checkbox ${id} bad part ids`);
    }
    if (item.type === "Image") {
      for (const k of Object.keys(res.imageParts ?? {})) if (!partIds.has(k)) badIds.push(`image ${id} unknown slot ${k}`);
      const maxBySlot = new Map(item.parts.map((p) => [p.id, p.maxAttachments]));
      for (const [k, urls] of Object.entries(res.imageParts ?? {})) {
        if (urls.length > (maxBySlot.get(k) ?? 50)) badIds.push(`image ${id} slot ${k} over maxAttachments`);
      }
    }
  }
  checks.push({
    name: "Trap 2: UUIDs + part ids map back exactly",
    passed: badIds.length === 0,
    detail: badIds.length ? badIds.slice(0, 5).join("; ") : `${Object.keys(result.items).length} items valid`,
  });

  // Trap 4: Signature / display-only items never filled.
  const forbidden = Object.keys(result.items).filter((id) => {
    const t = byId.get(id)?.type;
    return t && !["Radio", "Checkbox", "Freetext", "Image"].includes(t);
  });
  checks.push({
    name: "Trap 4: Signature / Title / Description untouched",
    passed: forbidden.length === 0,
    detail: forbidden.length ? `${forbidden.length} display/signature items in result` : "none present",
  });

  // 0% hallucination contract: every missing item has a prompt and no value; every answer has evidence.
  const contractIssues: string[] = [];
  for (const [id, res] of Object.entries(result.items)) {
    if (res.status === "missing") {
      if (!res.missingPrompt) contractIssues.push(`${id.slice(0, 8)} missing without missingPrompt`);
      if (res.value !== undefined && !(Array.isArray(res.value) && res.value.length === 0)) {
        contractIssues.push(`${id.slice(0, 8)} missing but has value`);
      }
      if (Object.values(res.imageParts ?? {}).some((u) => u.length > 0)) contractIssues.push(`${id.slice(0, 8)} missing but has photos`);
    } else if (res.evidence.length === 0) {
      contractIssues.push(`${id.slice(0, 8)} ${res.status} without evidence`);
    }
    if (res.status === "conflict" && !res.conflictNote) contractIssues.push(`${id.slice(0, 8)} conflict without note`);
  }
  checks.push({
    name: "No-hallucination contract (prompts, evidence, conflict notes)",
    passed: contractIssues.length === 0,
    detail: contractIssues.length ? contractIssues.slice(0, 5).join("; ") : "all items consistent",
  });

  // Trap 3: transcript evidence is verbatim and attributed to the right speaker.
  if (transcript) {
    let total = 0;
    const bad: string[] = [];
    const evidences = [
      ...Object.values(result.items).flatMap((r) => r.evidence),
      ...result.flags.flatMap((f) => f.evidence),
    ];
    for (const ev of evidences) {
      if (ev.type !== "transcript") continue;
      total++;
      const seg = transcript.segments[ev.segmentIndex];
      if (!seg) {
        bad.push(`segment ${ev.segmentIndex} out of range`);
        continue;
      }
      if (seg.speaker !== ev.speaker) bad.push(`seg ${ev.segmentIndex} speaker ${ev.speaker}≠${seg.speaker}`);
      if (Math.abs(seg.timeSeconds - ev.timeSeconds) > 0.01) bad.push(`seg ${ev.segmentIndex} time mismatch`);
      if (!normalizeForMatch(seg.text).includes(normalizeForMatch(ev.quote))) bad.push(`seg ${ev.segmentIndex} quote not verbatim`);
    }
    checks.push({
      name: "Trap 3: transcript quotes verbatim, speaker + timestamp correct",
      passed: bad.length === 0,
      detail: bad.length ? `${bad.length}/${total} bad: ${bad.slice(0, 3).join("; ")}` : `${total} quotes verified`,
    });
  }

  return checks;
}

// --- main scorer

export function scoreVisit(params: {
  label: string;
  checklist: Checklist;
  groundTruth: GroundTruth;
  result: CopilotRunResult;
  speakerRoles: SpeakerRoleAssignment[];
  transcript?: TranscriptInput;
  photoInputs: PhotoInput[];
}): VisitScore {
  const { label, checklist, groundTruth, result, speakerRoles, transcript, photoInputs } = params;
  const errors: string[] = [];

  // Resolve "<segment> > <title>" keys.
  const keyIndex = new Map<string, ChecklistItem[]>();
  for (const { item, segmentName } of walkItems(checklist)) {
    const k = `${segmentName} > ${itemTitle(item)}`;
    keyIndex.set(k, [...(keyIndex.get(k) ?? []), item]);
  }

  const units: UnitScore[] = [];
  const expectedConflicts: string[] = [];
  let lenientSkipped = 0;

  for (const [key, gt] of Object.entries(groundTruth.items)) {
    const matches = keyIndex.get(key) ?? [];
    if (matches.length !== 1) {
      errors.push(`${matches.length === 0 ? "Unresolved" : "Ambiguous"} ground-truth key: ${key}`);
      continue;
    }
    const item = matches[0];
    if (gt.lenient) {
      lenientSkipped++;
      continue;
    }
    if (gt.conflict) expectedConflicts.push(key);

    const res = result.items[item.id];
    const parts = partsOf(item);
    const textOf = (id: string) => parts.find((p) => p.id === id)?.label ?? `?${id.slice(0, 6)}`;
    const statusOk = (r: FilledItemResult | undefined) =>
      Boolean(r && (gt.status ? gt.status.includes(r.status) : ANSWERED.includes(r.status)));

    if (item.type === "Image") {
      const slotSpec = gt.image ?? (gt.missing ? Object.fromEntries(item.parts.map((p) => [p.title, [] as string[]])) : {});
      for (const [slotTitle, acceptable] of Object.entries(slotSpec)) {
        const part = item.parts.find((p) => p.title === slotTitle);
        if (!part) {
          errors.push(`Unknown image slot "${slotTitle}" in ${key}`);
          continue;
        }
        const assigned = (res?.imageParts?.[part.id] ?? []).map(photoIdOf);
        const expectAnswer = acceptable.length > 0;
        const predicted = assigned.length > 0;
        const correct = expectAnswer
          ? predicted && assigned.every((a) => acceptable.some((x) => a.startsWith(x.slice(0, 6))))
          : !predicted;
        units.push({
          key: `${key} [${slotTitle}]`,
          itemId: item.id,
          category: "Image slots",
          expectedAnswer: expectAnswer,
          predictedAnswer: predicted,
          correct,
          expected: expectAnswer ? acceptable.join("|") : "(empty)",
          got: predicted ? assigned.join(",") : "(empty)",
        });
      }
      continue;
    }

    const category: FieldCategory = item.type === "Radio" ? "Radio" : item.type === "Checkbox" ? "Checkbox" : "Freetext";
    if (!["Radio", "Checkbox", "Freetext"].includes(item.type)) {
      errors.push(`Ground truth targets non-fillable item: ${key}`);
      continue;
    }

    const predicted = isAnswered(res);
    let gotText = "(missing)";
    if (predicted && res) {
      if (typeof res.value === "string") gotText = item.type === "Radio" ? textOf(res.value) : res.value;
      else if (Array.isArray(res.value)) gotText = res.value.map(textOf).join(" + ") || "(none ticked)";
      gotText = `${gotText} [${res.status}]`;
    }

    if (gt.missing) {
      units.push({ key, itemId: item.id, category, expectedAnswer: false, predictedAnswer: predicted, correct: !predicted, expected: "(missing)", got: gotText });
      continue;
    }

    let correct = false;
    let expectedText = "";
    if (gt.radio) {
      expectedText = gt.radio.join(" | ");
      correct = statusOk(res) && typeof res?.value === "string" && gt.radio.includes(textOf(res.value));
    } else if (gt.checkbox) {
      expectedText = gt.checkbox.join(" + ");
      const got = Array.isArray(res?.value) ? res!.value.map(textOf).sort() : [];
      correct = statusOk(res) && JSON.stringify(got) === JSON.stringify([...gt.checkbox].sort());
    } else if (gt.checkboxParts) {
      expectedText = Object.entries(gt.checkboxParts).map(([t, v]) => `${v ? "✓" : "✗"} ${t}`).join("; ");
      const ticked = new Set(Array.isArray(res?.value) ? res!.value.map(textOf) : []);
      correct = statusOk(res) && Object.entries(gt.checkboxParts).every(([t, v]) => ticked.has(t) === v);
    } else if (gt.freetext) {
      expectedText = gt.freetext.map((g) => g.join("/")).join(" & ");
      correct = statusOk(res) && typeof res?.value === "string" && freetextMatches(res.value, gt.freetext);
    } else {
      errors.push(`Ground truth for ${key} has no expectation`);
      continue;
    }
    units.push({ key, itemId: item.id, category, expectedAnswer: true, predictedAnswer: predicted, correct, expected: expectedText, got: gotText });
  }

  // Aggregate.
  const answered = units.filter((u) => u.predictedAnswer);
  const answeredCorrect = answered.filter((u) => u.correct);
  const expectedAnswers = units.filter((u) => u.expectedAnswer);
  const expectedAnswersCorrect = expectedAnswers.filter((u) => u.correct && u.predictedAnswer);
  const expectedEmpty = units.filter((u) => !u.expectedAnswer);
  const hallucinated = expectedEmpty.filter((u) => u.predictedAnswer);

  const categories: FieldCategory[] = ["Radio", "Checkbox", "Freetext", "Image slots"];
  const fieldAccuracy = categories.map((category) => {
    const us = units.filter((u) => u.category === category);
    const correct = us.filter((u) => u.correct).length;
    return { category, accuracy: ratio(correct, us.length, 0), samples: us.length, correct };
  });

  // Conflicts.
  const detectedKeys: string[] = [];
  const keyById = new Map<string, string>();
  for (const { item, segmentName } of walkItems(checklist)) keyById.set(item.id, `${segmentName} > ${itemTitle(item)}`);
  for (const [id, r] of Object.entries(result.items)) if (r.status === "conflict") detectedKeys.push(keyById.get(id) ?? id);
  const missedConflicts = expectedConflicts.filter((k) => !detectedKeys.includes(k));
  const conflictRecall = expectedConflicts.length ? ratio(expectedConflicts.length - missedConflicts.length, expectedConflicts.length) : null;

  // Flags.
  const producedFlags = [...new Set(result.flags.map((f) => f.category))];
  const missedFlags = groundTruth.expectedFlags.filter((c) => !producedFlags.includes(c));
  const allowed = new Set([...groundTruth.expectedFlags, ...(groundTruth.optionalFlags ?? [])]);
  const unexpectedFlags = producedFlags.filter((c) => !allowed.has(c));
  const flagRecall = ratio(groundTruth.expectedFlags.length - missedFlags.length, groundTruth.expectedFlags.length);

  // Speaker roles.
  const roleRows = Object.entries(groundTruth.speakerRoles).map(([speaker, expected]) => {
    const got = speakerRoles.find((r) => r.speaker === speaker)?.role ?? "(none)";
    return { speaker, expected, got, correct: got === expected };
  });
  const speakerRoleAccuracy = ratio(roleRows.filter((r) => r.correct).length, roleRows.length);

  const traps = runTrapChecks({ checklist, result, transcript, photoInputs });
  const trapPassRate = ratio(traps.filter((t) => t.passed).length, traps.length);

  const total = Object.values(result.items).length;
  const fillRate = ratio(Object.values(result.items).filter((r) => ANSWERED.includes(r.status)).length, total, 0);
  const precision = ratio(answeredCorrect.length, answered.length, 0);
  const recall = ratio(expectedAnswersCorrect.length, expectedAnswers.length, 0);
  const hallucinationRate = ratio(hallucinated.length, expectedEmpty.length, 0);

  const overall =
    0.3 * precision +
    0.3 * recall +
    0.15 * (1 - hallucinationRate) +
    0.1 * trapPassRate +
    0.05 * speakerRoleAccuracy +
    0.05 * flagRecall +
    0.05 * (conflictRecall ?? 1);

  return {
    visitId: groundTruth.visitId,
    label,
    precision,
    recall,
    fillRate,
    hallucinationRate,
    conflictRecall,
    flagRecall,
    speakerRoleAccuracy,
    trapPassRate,
    overall,
    counts: {
      unitsScored: units.length,
      answered: answered.length,
      answeredCorrect: answeredCorrect.length,
      expectedAnswers: expectedAnswers.length,
      expectedAnswersCorrect: expectedAnswersCorrect.length,
      expectedEmpty: expectedEmpty.length,
      hallucinated: hallucinated.length,
      lenientSkipped,
    },
    fieldAccuracy,
    conflicts: {
      expected: expectedConflicts,
      detected: detectedKeys,
      missed: missedConflicts,
      extra: detectedKeys.filter((k) => !expectedConflicts.includes(k)),
    },
    flags: { expected: groundTruth.expectedFlags, produced: producedFlags, missed: missedFlags, unexpected: unexpectedFlags },
    speakerRoles: roleRows,
    traps,
    units,
    errors,
  };
}

/** Pools several visits into the shapes Person 1's Benchmark tab reads (AnalyticsPayload). */
export function toAnalyticsShapes(scores: VisitScore[]) {
  const categories: FieldCategory[] = ["Radio", "Checkbox", "Freetext", "Image slots"];
  return {
    evalByVisit: scores.map((s) => ({
      visitId: s.visitId,
      label: s.label,
      precision: round(s.precision),
      recall: round(s.recall),
      fillRate: round(s.fillRate),
    })),
    fieldAccuracy: categories.map((category) => {
      const rows = scores.flatMap((s) => s.fieldAccuracy.filter((f) => f.category === category));
      const samples = rows.reduce((a, r) => a + r.samples, 0);
      const correct = rows.reduce((a, r) => a + r.correct, 0);
      return { category, accuracy: round(ratio(correct, samples, 0)), samples };
    }),
  };
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
