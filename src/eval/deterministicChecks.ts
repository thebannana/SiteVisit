/**
 * Deterministic (no-Gemini) checks of the pipeline's TypeScript logic: Trap 1 junk filter,
 * short-ID <-> UUID round trip, ConditionalAction visibility (show/hide, partFilled, hidden items
 * counting as unfilled, block/segment scope) and Stage 3's post-processing guards.
 */
import type { Checklist } from "@/types/checklist.types";
import type { FilledItemResult } from "@/types/copilot";
import { buildChecklistShortIndex, computeVisibleItemIds } from "@/lib/pipeline/conditionalEngine";
import { assembleRunResult, type RawJudgeOutput } from "@/lib/pipeline/crossCheckMapper";
import { filterValidPhotos } from "@/lib/pipeline/visionTriage";
import type { PhotoManifest, TranscriptAnalysis } from "@/lib/pipeline/types";

export interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

function check(name: string, passed: boolean, detail: string): CheckResult {
  return { name, passed, detail };
}

const C = { textColor: "#000", backgroundColor: "#fff" };

/** Small synthetic checklist exercising every kind of conditional scope. */
export function buildConditionalFixture(): Checklist {
  return {
    type: "h360Offer",
    name: "Conditional fixture",
    blocks: [
      {
        name: "A",
        ...C,
        segments: [
          {
            name: "A1",
            ...C,
            items: [
              { id: "title-1", type: "Title", title: "Heading" },
              {
                id: "radio-r",
                type: "Radio",
                title: "Solar thermal present?",
                description: "",
                required: true,
                isDropdown: false,
                parts: [
                  { id: "r-yes", text: "Yes" },
                  { id: "r-no", text: "No" },
                ],
              },
              {
                id: "image-i1",
                type: "Image",
                title: "Solar thermal photos",
                description: "",
                conditionalAction: {
                  action: "show",
                  condition: { type: "partFilled", filled: true, itemId: "radio-r", partId: "r-yes" },
                },
                parts: [
                  { id: "i1-p1", title: "Outside view", description: "", required: true, maxAttachments: 2, allowedAttachmentType: "Image" },
                ],
              },
              {
                id: "checkbox-c",
                type: "Checkbox",
                title: "Collector issues",
                description: "",
                conditionalAction: {
                  action: "hide",
                  condition: { type: "partFilled", filled: true, itemId: "radio-r", partId: "r-no" },
                },
                parts: [
                  { id: "c-p1", text: "Broken collectors", required: false },
                  { id: "c-p2", text: "Leaking", required: false },
                ],
              },
              { id: "sig-1", type: "Signature", title: "Sign", description: "", required: true, locksSegment: true, signingPersonType: "User" },
            ],
          },
          {
            name: "A2",
            ...C,
            conditionalAction: {
              action: "show",
              condition: { type: "partFilled", filled: true, itemId: "radio-r", partId: "r-yes" },
            },
            items: [{ id: "free-f", type: "Freetext", title: "Collector details", description: "", required: false, rows: 3, isSingleLine: false }],
          },
        ],
      },
      {
        name: "B",
        ...C,
        conditionalAction: {
          action: "hide",
          condition: { type: "partFilled", filled: true, itemId: "checkbox-c", partId: "c-p1" },
        },
        segments: [
          {
            name: "B1",
            ...C,
            items: [{ id: "free-g", type: "Freetext", title: "Replacement plan", description: "", required: false, rows: 2, isSingleLine: true }],
          },
        ],
      },
    ],
  };
}

function res(itemId: string, value: string | string[]): FilledItemResult {
  return { itemId, status: "filled", confidence: 1, value, evidence: [] };
}

function visibleList(checklist: Checklist, results: Record<string, FilledItemResult>): string {
  return [...computeVisibleItemIds(checklist, results)].sort().join(",");
}

function emptyManifest(idx: number, file: string, overrides: Partial<PhotoManifest> = {}): PhotoManifest {
  return {
    photoIndex: idx,
    fileName: file,
    fileUrl: `/demo-data/images/${file}`,
    category: "meter_reading",
    secondaryCategories: [],
    description: file,
    detectedTileType: "None",
    ocrText: [],
    hazards: [],
    quality: { hasGlare: false, isBlurry: false, tooDark: false, fingerOrShadow: false, notes: "" },
    ...overrides,
  };
}

export function runDeterministicChecks(exampleChecklist: Checklist): CheckResult[] {
  const out: CheckResult[] = [];

  // 1. Trap 1 junk filter.
  const kept = filterValidPhotos([
    { fileName: "__MACOSX/images/._a.jpeg" },
    { fileName: "images/._b.jpeg" },
    { fileName: "._c.jpg" },
    { fileName: ".DS_Store" },
    { fileName: "notes.pdf" },
    { fileName: "__MACOSX\\images\\d.jpeg" },
    { fileName: "images/ok1.jpeg" },
    { fileName: "OK2.PNG" },
  ]).map((p) => p.fileName);
  out.push(
    check(
      "Trap 1: junk filter keeps only real images",
      JSON.stringify(kept) === JSON.stringify(["images/ok1.jpeg", "OK2.PNG"]),
      `kept ${JSON.stringify(kept)}`
    )
  );

  // 2. Short-ID index on Reonic's example checklist.
  const idx = buildChecklistShortIndex(exampleChecklist);
  const allItems = exampleChecklist.blocks.flatMap((b) => b.segments.flatMap((s) => s.items));
  const fillable = allItems.filter((i) => ["Radio", "Checkbox", "Freetext", "Image"].includes(i.type));
  const shortIds = idx.items.map((i) => i.shortId);
  const partShortIds = idx.items.flatMap((i) => i.parts.map((p) => p.shortId));
  const roundTrip = idx.items.every(
    (i) =>
      idx.shortToRealItem[i.shortId] === i.realId &&
      idx.realToShortItem[i.realId] === i.shortId &&
      i.parts.every((p) => idx.shortToRealPart[p.shortId]?.partId === p.realId && idx.shortToRealPart[p.shortId]?.itemId === i.realId)
  );
  out.push(
    check(
      "Short IDs: only fillable items, unique, round-trip to UUIDs",
      idx.items.length === fillable.length &&
        new Set(shortIds).size === shortIds.length &&
        new Set(partShortIds).size === partShortIds.length &&
        shortIds.every((s) => /^ITEM_\d+$/.test(s)) &&
        roundTrip &&
        !idx.items.some((i) => ["Signature", "Title", "Description"].includes(i.type as string)),
      `${idx.items.length}/${allItems.length} items indexed, ${partShortIds.length} parts, max UUID length ${Math.max(...allItems.map((i) => i.id.length))} → short IDs ≤ ${Math.max(...partShortIds.map((s) => s.length))} chars`
    )
  );

  // 3. ConditionalAction scenarios.
  const fx = buildConditionalFixture();
  const scenarios: { name: string; results: Record<string, FilledItemResult>; expect: string }[] = [
    {
      name: "nothing answered → show-items hidden, hide-items visible",
      results: {},
      expect: "checkbox-c,free-g,radio-r,sig-1,title-1",
    },
    {
      name: "radio=Yes → item show, segment show, block visible",
      results: { "radio-r": res("radio-r", "r-yes") },
      expect: "checkbox-c,free-f,free-g,image-i1,radio-r,sig-1,title-1",
    },
    {
      name: "radio=No → hide item, segment hidden",
      results: { "radio-r": res("radio-r", "r-no") },
      expect: "free-g,radio-r,sig-1,title-1",
    },
    {
      name: "checkbox part ticked → block hidden",
      results: { "radio-r": res("radio-r", "r-yes"), "checkbox-c": res("checkbox-c", ["c-p1"]) },
      expect: "checkbox-c,free-f,image-i1,radio-r,sig-1,title-1",
    },
    {
      name: "ticked part of a HIDDEN item counts as unfilled",
      results: { "radio-r": res("radio-r", "r-no"), "checkbox-c": res("checkbox-c", ["c-p1"]) },
      expect: "free-g,radio-r,sig-1,title-1",
    },
  ];
  for (const s of scenarios) {
    const got = visibleList(fx, s.results);
    out.push(check(`Conditional: ${s.name}`, got === s.expect, `visible = ${got}`));
  }

  // 4. Stage 3 assembly guards (short IDs → UUIDs, invalid parts, evidence guard, hidden pruning).
  const fxIdx = buildChecklistShortIndex(fx);
  const sid = (realId: string) => fxIdx.realToShortItem[realId];
  const pid = (itemId: string, partId: string) => fxIdx.realPartToShort[`${itemId}:${partId}`];
  const transcript: TranscriptAnalysis = {
    meetingName: "fixture",
    speakerRoles: [],
    claims: [
      {
        claimIndex: 0,
        topic: "solar thermal",
        domain: "heating",
        normalizedValue: "yes",
        speaker: "Speaker 2",
        speakerRole: "Homeowner",
        segmentIndex: 3,
        timeSeconds: 12,
        quote: "We have solar thermal",
        confidence: 0.9,
        isRoughGuess: false,
      },
    ],
  };
  const photos = [emptyManifest(0, "roof.jpeg", { category: "solar_thermal" })];
  const raw: RawJudgeOutput = {
    decisions: [
      { itemShortId: sid("radio-r"), status: "filled", confidence: 0.9, selectedPartShortId: pid("radio-r", "r-yes"), evidencePhotoIndices: [], evidenceClaimIndices: [0], evidenceVoiceNoteIndices: [] },
      { itemShortId: sid("image-i1"), status: "filled", confidence: 0.8, imagePartAssignments: [{ partShortId: pid("image-i1", "i1-p1"), photoIndices: [0, 0, 7] }], evidencePhotoIndices: [], evidenceClaimIndices: [], evidenceVoiceNoteIndices: [] },
      // wrong item's part → must not be accepted
      { itemShortId: sid("checkbox-c"), status: "filled", confidence: 0.7, selectedPartShortIds: [pid("radio-r", "r-no")], evidencePhotoIndices: [0], evidenceClaimIndices: [], evidenceVoiceNoteIndices: [] },
      // answer without any evidence → must be demoted to missing
      { itemShortId: sid("free-f"), status: "filled", confidence: 0.9, freetextValue: "3 flat collectors", evidencePhotoIndices: [], evidenceClaimIndices: [], evidenceVoiceNoteIndices: [] },
      // unknown short id → ignored
      { itemShortId: "ITEM_999", status: "filled", confidence: 1, freetextValue: "x", evidencePhotoIndices: [], evidenceClaimIndices: [0], evidenceVoiceNoteIndices: [] },
    ],
    flags: [],
  };
  const assembled = assembleRunResult({ runId: "t", checklistTemplate: fx, photos, transcript, startedAtMs: Date.now(), raw });
  const it = assembled.items;
  const keys = Object.keys(it).sort().join(",");
  out.push(
    check(
      "Stage 3: radio short part ID maps back to UUID",
      it["radio-r"]?.value === "r-yes" && it["radio-r"]?.status === "filled",
      `radio-r = ${JSON.stringify(it["radio-r"]?.value)}`
    )
  );
  out.push(
    check(
      "Stage 3: photo assigned to exact ImagePart slot, deduped, bad index dropped",
      JSON.stringify(it["image-i1"]?.imageParts) === JSON.stringify({ "i1-p1": ["/demo-data/images/roof.jpeg"] }),
      `imageParts = ${JSON.stringify(it["image-i1"]?.imageParts)}`
    )
  );
  out.push(
    check(
      "Stage 3: another item's part ID rejected → missing",
      it["checkbox-c"]?.status === "missing" && !!it["checkbox-c"]?.missingPrompt,
      `checkbox-c = ${it["checkbox-c"]?.status}`
    )
  );
  out.push(
    check(
      "Stage 3: evidence-free answer demoted to missing",
      it["free-f"]?.status === "missing" && it["free-f"]?.value === undefined && !!it["free-f"]?.missingPrompt,
      `free-f = ${it["free-f"]?.status} / ${it["free-f"]?.missingPrompt}`
    )
  );
  out.push(
    check(
      "Stage 3: Signature/Title never emitted, every visible fillable item present",
      keys === "checkbox-c,free-f,free-g,image-i1,radio-r",
      `items = ${keys}`
    )
  );

  return out;
}
