import { Type } from "@google/genai";
import type { Checklist, ImageItem } from "@/types/checklist.types";
import type {
  CopilotRunResult,
  EvidenceRef,
  FilledItemResult,
  PlannerFlag,
} from "@/types/copilot";
import {
  buildChecklistShortIndex,
  computeVisibleItemIds,
} from "./conditionalEngine";
import { generateStructured, JUDGE_MODEL, JUDGE_THINKING, runWithConcurrency } from "./geminiClient";
import type {
  PhotoManifest,
  TranscriptAnalysis,
  VoiceNoteInput,
} from "./types";

const crossCheckResponseSchema = {
  type: Type.OBJECT,
  properties: {
    decisions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          itemShortId: { type: Type.STRING },
          status: { type: Type.STRING, enum: ["filled", "missing", "conflict"] },
          confidence: { type: Type.NUMBER },
          selectedPartShortId: { type: Type.STRING },
          selectedPartShortIds: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          freetextValue: { type: Type.STRING },
          imagePartAssignments: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                partShortId: { type: Type.STRING },
                photoIndices: {
                  type: Type.ARRAY,
                  items: { type: Type.INTEGER },
                },
              },
              required: ["partShortId", "photoIndices"],
            },
          },
          evidencePhotoIndices: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
          },
          evidenceClaimIndices: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
          },
          evidenceVoiceNoteIndices: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
          },
          conflictNote: { type: Type.STRING },
          missingPrompt: { type: Type.STRING },
        },
        required: [
          "itemShortId",
          "status",
          "confidence",
          "evidencePhotoIndices",
          "evidenceClaimIndices",
          "evidenceVoiceNoteIndices",
        ],
      },
    },
    flags: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          level: { type: Type.STRING, enum: ["high", "medium", "low"] },
          category: {
            type: Type.STRING,
            enum: [
              "meter_cabinet",
              "asbestos",
              "dimensions",
              "heating",
              "grid_rules",
            ],
          },
          title: { type: Type.STRING },
          description: { type: Type.STRING },
          evidencePhotoIndices: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
          },
          evidenceClaimIndices: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
          },
          evidenceVoiceNoteIndices: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
          },
        },
        required: [
          "level",
          "category",
          "title",
          "description",
          "evidencePhotoIndices",
          "evidenceClaimIndices",
          "evidenceVoiceNoteIndices",
        ],
      },
    },
  },
  required: ["decisions", "flags"],
};

const decisionsResponseSchema = {
  type: Type.OBJECT,
  properties: { decisions: crossCheckResponseSchema.properties.decisions },
  required: ["decisions"],
};

const flagsResponseSchema = {
  type: Type.OBJECT,
  properties: { flags: crossCheckResponseSchema.properties.flags },
  required: ["flags"],
};

export interface RawDecision {
  itemShortId: string;
  status: "filled" | "missing" | "conflict";
  confidence: number;
  selectedPartShortId?: string;
  selectedPartShortIds?: string[];
  freetextValue?: string;
  imagePartAssignments?: Array<{
    partShortId: string;
    photoIndices: number[];
  }>;
  evidencePhotoIndices: number[];
  evidenceClaimIndices: number[];
  evidenceVoiceNoteIndices: number[];
  conflictNote?: string;
  missingPrompt?: string;
}

export interface RawFlag {
  level: "high" | "medium" | "low";
  category: PlannerFlag["category"];
  title: string;
  description: string;
  evidencePhotoIndices: number[];
  evidenceClaimIndices: number[];
  evidenceVoiceNoteIndices: number[];
}

export interface RawJudgeOutput {
  decisions: RawDecision[];
  flags: RawFlag[];
}

function buildQualityIssues(photo: PhotoManifest): string[] | undefined {
  const issues: string[] = [];
  if (photo.quality.hasGlare) issues.push("glare");
  if (photo.quality.isBlurry) issues.push("blurry");
  if (photo.quality.tooDark) issues.push("too_dark");
  if (photo.quality.fingerOrShadow) issues.push("finger_in_frame");
  return issues.length > 0 ? issues : undefined;
}

function buildEvidenceRefs(
  photoIndices: number[],
  claimIndices: number[],
  voiceIndices: number[],
  photos: PhotoManifest[],
  transcript: TranscriptAnalysis,
  voiceNotes: VoiceNoteInput[]
): EvidenceRef[] {
  const refs: EvidenceRef[] = [];
  const seenPhotos = new Set<number>();
  for (const pIdx of photoIndices) {
    if (seenPhotos.has(pIdx)) continue;
    const photo = photos[pIdx];
    if (!photo) continue;
    seenPhotos.add(pIdx);
    refs.push({
      type: "photo",
      fileUrl: photo.fileUrl,
      fileName: photo.fileName,
      caption: photo.description,
      qualityIssues: buildQualityIssues(photo),
    });
  }

  const seenClaims = new Set<number>();
  for (const cIdx of claimIndices) {
    if (seenClaims.has(cIdx)) continue;
    const claim = transcript.claims[cIdx];
    if (!claim) continue;
    seenClaims.add(cIdx);
    refs.push({
      type: "transcript",
      segmentIndex: claim.segmentIndex,
      timeSeconds: claim.timeSeconds,
      speaker: claim.speaker,
      speakerRole: claim.speakerRole,
      quote: claim.quote,
    });
  }

  const seenVoice = new Set<number>();
  for (const vIdx of voiceIndices) {
    if (seenVoice.has(vIdx)) continue;
    const vn = voiceNotes[vIdx];
    if (!vn) continue;
    seenVoice.add(vIdx);
    refs.push({
      type: "voice_note",
      timestamp: vn.timestamp,
      quote: vn.quote,
    });
  }

  return refs;
}

export function defaultMissingPrompt(type: string, title: string): string {
  if (type === "Image") {
    return `No suitable photo yet for "${title}". Could you send us a clear photo of it?`;
  }
  return `We could not confirm "${title}" during the visit. Could you let us know?`;
}

/**
 * Evaluates Reonic's built-in "Photo quality check" checkbox items deterministically from Stage 1
 * quality flags. Scope: the photos actually assigned to Image items in the SAME segment (the
 * "planning documentation" photos the checkbox refers to), so a glare shot that was retaken and
 * replaced does not fail the check. Unticked parts = defects; then the item asks for a retake.
 */
function applyPhotoQualityCheckboxes(
  checklist: Checklist,
  photos: PhotoManifest[],
  items: Record<string, FilledItemResult>
) {
  const photoByUrl = new Map(photos.map((p) => [p.fileUrl, p]));

  for (const block of checklist.blocks) {
    for (const segment of block.segments) {
      for (const item of segment.items) {
        if (item.type !== "Checkbox" || !item.title.toLowerCase().includes("photo quality check")) {
          continue;
        }
        if (!items[item.id]) continue;

        const scoped: PhotoManifest[] = [];
        for (const sibling of segment.items) {
          if (sibling.type !== "Image") continue;
          for (const urls of Object.values(items[sibling.id]?.imageParts ?? {})) {
            for (const u of urls) {
              const p = photoByUrl.get(u);
              if (p && !scoped.includes(p)) scoped.push(p);
            }
          }
        }

        if (scoped.length === 0) {
          items[item.id] = {
            itemId: item.id,
            status: "missing",
            confidence: 0,
            evidence: [],
            missingPrompt: "Photo quality can only be checked once the meter / connection box photos are uploaded.",
          };
          continue;
        }

        const glare = scoped.filter((p) => p.quality.hasGlare);
        const dark = scoped.filter((p) => p.quality.tooDark);
        const finger = scoped.filter((p) => p.quality.fingerOrShadow);
        const blurry = scoped.filter((p) => p.quality.isBlurry);

        const checkedIds: string[] = [];
        const failed: string[] = [];
        for (const part of item.parts) {
          const text = part.text.toLowerCase();
          let ok = true;
          if (text.includes("reflection")) ok = glare.length === 0;
          else if (text.includes("brightness")) ok = dark.length === 0;
          else if (text.includes("finger") || text.includes("shadow")) ok = finger.length === 0 && blurry.length === 0;
          else if (text.includes("angle")) ok = scoped.length >= 2;
          else ok = false; // unknown criterion: never tick blindly
          if (ok) checkedIds.push(part.id);
          else failed.push(part.text);
        }

        const problemPhotos = [...new Set([...glare, ...dark, ...finger, ...blurry])];
        const evidence: EvidenceRef[] = (problemPhotos.length > 0 ? problemPhotos : scoped)
          .slice(0, 4)
          .map((p) => ({
            type: "photo",
            fileUrl: p.fileUrl,
            fileName: p.fileName,
            caption: p.quality.notes || p.description,
            qualityIssues: buildQualityIssues(p),
          }));

        items[item.id] = {
          itemId: item.id,
          status: "filled",
          confidence: 0.95,
          value: checkedIds,
          evidence,
          ...(failed.length > 0
            ? {
                missingPrompt: `Please retake: ${problemPhotos
                  .map((p) => `${p.fileName} (${(buildQualityIssues(p) ?? []).join(", ")})`)
                  .join("; ") || "add a second angle"}. Failed: ${failed.join(" / ")}.`,
              }
            : {}),
        };
      }
    }
  }
}

/**
 * Stage 3: Cross-checks Stage 1 PhotoManifests against Stage 2 TranscriptAnalysis
 * and live voice notes, maps answers via short IDs back to exact Reonic UUIDs,
 * evaluates ConditionalAction visibility, detects conflicts, and emits PlannerFlags.
 */
export async function runCrossCheckMapper(params: {
  runId: string;
  checklistTemplate: Checklist;
  photos: PhotoManifest[];
  transcript: TranscriptAnalysis;
  voiceNotes?: VoiceNoteInput[];
  startedAtMs: number;
}): Promise<CopilotRunResult> {
  const {
    runId,
    checklistTemplate,
    photos,
    transcript,
    voiceNotes = [],
    startedAtMs,
  } = params;

  const shortIndex = buildChecklistShortIndex(checklistTemplate);

  const itemSpecs = shortIndex.items.map((item) => ({
    itemShortId: item.shortId,
    block: item.blockName,
    segment: item.segmentName,
    type: item.type,
    title: item.title,
    description: item.description,
    required: Boolean(item.required),
    parts: item.parts.map((p) => ({
      partShortId: p.shortId,
      label: p.label,
    })),
  }));

  const photoSpecs = photos.map((p) => ({
    photoIndex: p.photoIndex,
    category: p.category,
    secondaryCategories: p.secondaryCategories,
    description: p.description,
    detectedTileType: p.detectedTileType,
    ocrText: p.ocrText,
    hazards: p.hazards,
    quality: p.quality,
  }));

  const claimSpecs = transcript.claims.map((c) => ({
    claimIndex: c.claimIndex,
    topic: c.topic,
    domain: c.domain,
    normalizedValue: c.normalizedValue,
    speakerRole: c.speakerRole,
    timeSeconds: c.timeSeconds,
    quote: c.quote,
    isRoughGuess: c.isRoughGuess,
  }));

  const voiceSpecs = voiceNotes.map((v, idx) => ({
    voiceNoteIndex: idx,
    timestamp: v.timestamp,
    quote: v.quote,
  }));

  const decisionRules = `CRITICAL RULES:
0. Return exactly one decision for EVERY item in CHECKLIST ITEMS (and only for those). Keep notes short (max ~25 words). Write freetextValue, conflictNote and missingPrompt in the same language as the checklist item titles, even when the transcript or photo text uses another language.
1. NEVER invent or hallucinate missing information. If neither photos, transcript, nor voice notes answer an item (e.g. Customer's date of birth if not stated, Power of attorney if promised by email, missing photos), set status="missing" and write a polite, specific missingPrompt (question to text the homeowner or ask the consultant).
2. Sub-slot precision for Image items: assign photos to the EXACT partShortId inside imagePartAssignments (e.g., "Roof surfaces to cover" vs "Roof surfaces not to cover"; "Current heating system" vs "Nameplate of the current heating system"). Put clear photos in the matching slot; if a required slot has no matching photo, leave its photoIndices empty.
   - Precision over recall: a photo belongs in a slot only if the slot's subject is the PRIMARY subject of the photo (use the Stage 1 category first). Give each photo its single best slot; reuse a photo in a second slot only when it genuinely documents both (e.g. a solar-thermal roof photo for both "roof surfaces" and "solar thermal system"). A roof close-up is not a scaffolding area, a boiler is not the indoor-unit location, a facade overview is not the outdoor-unit location.
   - Leave a slot empty rather than filling it with a loosely related photo. Photos that fit no slot stay unassigned (e.g. a wallbox when no slot asks for it).
   - Slots that must be "readable" (meter number / reading): never use a photo with hasGlare, isBlurry or tooDark when a clean photo of the same subject exists; mention the retake in the evidence instead.
3. Radio & Checkbox items: return exact selectedPartShortId (Radio) or selectedPartShortIds[] (Checkbox).
4. Freetext items: synthesize concise, factual engineering values (e.g. "71 cm wide x 198 cm high door; lowest beam 185 cm; ceiling 215 cm", or meter serial + reading).
5. Speaker authority & Conflict Detection:
   - Consultant measurements/identifications and live voice notes outweigh rough Homeowner guesses (isRoughGuess=true).
   - Whenever a photo OR consultant measurement contradicts a homeowner statement (e.g., homeowner claimed "only 1 active meter" while photo/consultant shows 2; homeowner guessed "Beaver tail" tiles while photo/consultant shows "Frankfurt pan tile"; homeowner guessed 80 cm door while consultant measured 71 cm; cabinet looks old with screw fuses despite homeowner saying modern), set status="conflict", attach BOTH photo and transcript evidence indices, and explain clearly in conflictNote!
   - Especially when a PHOTO contradicts what was said (e.g. photo tile profile, meter type/count, OCR meter reading/serial vs spoken digits) and nobody resolved it in the conversation, use status="conflict".
   - A conflict item STILL returns the most authoritative value (photo / consultant measurement > homeowner guess) in selectedPartShortId / selectedPartShortIds / freetextValue.
8. Only use "filled" when at least one evidence index (photo, claim or voice note) supports the value. Items that were never discussed and are not visible in any photo (e.g. heritage protection never mentioned, control-box type left to the electrician, PV wishes when the customer explicitly postponed PV, 2.8.0 photo when nothing is fed in yet) are "missing".
6. Notice: PV vs Heat Pump grid registration blocks share similar questions ("Customer's date of birth", "Meter number", "Meter location", "Option for reduced grid fees (§ 14a EnWG)", "Power of attorney"). Populate BOTH blocks if applicable (or leave PV registration items missing if the customer explicitly declined PV for now, e.g. heat-pump-only visit).`;

  const flagRules = `Emit PlannerFlag[] for expensive or safety-relevant surprises discovered in the photos (Stage 1 hazards!) or speech. One flag per distinct issue; cite the photo / claim / voice-note indices that show it; titles <= 10 words, descriptions <= 40 words, in English.
   - category "meter_cabinet": old cabinet / screw fuses / wooden board / no free slot / ~€3,500 replacement needed
   - category "asbestos": corrugated fibre-cement / potential asbestos roof
   - category "dimensions": low boiler room ceiling (< 2.10 m requiring a low buffer tank) or narrow door / stair passage (< 75 cm wide or < 1.90 m high)
   - category "heating": R290 propane clearance (1 m from drainage shaft / light well), oversized or failing old boiler, oil tank removal
   - category "grid_rules": § 14a EnWG Module 1/2, two meters needing merge, existing balcony solar that must be registered.
Do not invent issues that no evidence supports; return an empty list if there are none.`;

  const evidenceSection = `STAGE 1 PHOTO MANIFESTS:
${JSON.stringify(photoSpecs)}

STAGE 2 TRANSCRIPT CLAIMS:
${JSON.stringify(claimSpecs)}

LIVE VOICE NOTES:
${JSON.stringify(voiceSpecs)}`;

  // Split the judge into one call per checklist block (max 25 items each), run in parallel. A single call
  // for ~55 items with evidence hit MAX_TOKENS; per-block calls keep every structured output small.
  const chunks: (typeof itemSpecs)[] = [];
  for (const block of checklistTemplate.blocks) {
    const ids = new Set(block.segments.flatMap((s) => s.items.map((i) => shortIndex.realToShortItem[i.id]).filter(Boolean)));
    const blockSpecs = itemSpecs.filter((s) => ids.has(s.itemShortId));
    for (let i = 0; i < blockSpecs.length; i += 25) chunks.push(blockSpecs.slice(i, i + 25));
  }
  const blockNames = [...new Set(itemSpecs.map((s) => s.block))].join(" | ");

  const decisionCalls = runWithConcurrency(chunks, 4, (chunk, i) =>
    generateStructured<{ decisions: RawDecision[] }>({
      model: JUDGE_MODEL,
      parts: [
        {
          text: `You are Stage 3 (Cross-Check Judge & Schema Mapper), part ${i + 1}/${chunks.length}, for Reonic Site Visit Copilot.
Map the evidence from Stage 1 (photos) + Stage 2 (transcript claims) + live consultant voice notes onto the checklist items below using ONLY the provided short IDs (ITEM_*, ITEM_*_P*) and indices (photoIndex, claimIndex, voiceNoteIndex). The full checklist has these blocks: ${blockNames}; other parts are judged separately.

${decisionRules}

CHECKLIST ITEMS (SHORT IDS):
${JSON.stringify(chunk)}

${evidenceSection}

OUTPUT LANGUAGE: write every freetextValue, conflictNote and missingPrompt in the language of the checklist item titles above (e.g. titles in English → answer in English, never German), translating transcript or photo text where needed.`,
        },
      ],
      responseSchema: decisionsResponseSchema,
      label: `crosscheck:${i + 1}/${chunks.length}`,
      retries: 2,
      thinkingLevel: JUDGE_THINKING,
      validate: (out) => {
        const wanted = new Set(chunk.map((c) => c.itemShortId));
        const covered = new Set((out.decisions ?? []).map((d) => d.itemShortId).filter((id) => wanted.has(id)));
        return covered.size < Math.ceil(wanted.size * 0.8) ? `covered only ${covered.size}/${wanted.size} items` : null;
      },
    })
  );

  const flagCall = generateStructured<{ flags: RawFlag[] }>({
    model: JUDGE_MODEL,
    parts: [
      {
        text: `You are Stage 3b (Planner Red-Flag Detector) for Reonic Site Visit Copilot, a PV + heat pump technical site visit.
${flagRules}

${evidenceSection}`,
      },
    ],
    responseSchema: flagsResponseSchema,
    label: "crosscheck:flags",
    retries: 2,
    thinkingLevel: JUDGE_THINKING,
  }).catch((err) => {
    console.error("Stage 3b flag detection failed, continuing without flags:", err);
    return { flags: [] as RawFlag[] };
  });

  const [decisionParts, flagOut] = await Promise.all([decisionCalls, flagCall]);
  const raw: RawJudgeOutput = {
    decisions: decisionParts.flatMap((p) => p.decisions ?? []),
    flags: flagOut.flags ?? [],
  };

  return assembleRunResult({ runId, checklistTemplate, photos, transcript, voiceNotes, startedAtMs, raw });
}

/**
 * Deterministic second half of Stage 3 (no Gemini): maps the judge's short IDs back to Reonic
 * UUIDs, validates part IDs per item, applies the hallucination guards, auto-ticks photo quality
 * checks, prunes items hidden by ConditionalAction and computes stats. Exported for the eval suite.
 */
export function assembleRunResult(params: {
  runId: string;
  checklistTemplate: Checklist;
  photos: PhotoManifest[];
  transcript: TranscriptAnalysis;
  voiceNotes?: VoiceNoteInput[];
  startedAtMs: number;
  raw: RawJudgeOutput;
}): CopilotRunResult {
  const { runId, checklistTemplate, photos, transcript, voiceNotes = [], startedAtMs, raw } = params;
  const shortIndex = buildChecklistShortIndex(checklistTemplate);

  const itemMetadataMap = new Map<string, ImageItem>();
  for (const block of checklistTemplate.blocks) {
    for (const seg of block.segments) {
      for (const it of seg.items) {
        if (it.type === "Image") itemMetadataMap.set(it.id, it);
      }
    }
  }

  const mappedItems: Record<string, FilledItemResult> = {};
  const usedPhotoUrls = new Set<string>();

  for (const d of raw.decisions) {
    const realItemId = shortIndex.shortToRealItem[d.itemShortId];
    if (!realItemId) continue;

    const itemSpec = shortIndex.items.find((i) => i.realId === realItemId);
    if (!itemSpec) continue;

    const evidence = buildEvidenceRefs(
      d.evidencePhotoIndices ?? [],
      d.evidenceClaimIndices ?? [],
      d.evidenceVoiceNoteIndices ?? [],
      photos,
      transcript,
      voiceNotes
    );

    const result: FilledItemResult = {
      itemId: realItemId,
      status: d.status,
      confidence: Math.max(0, Math.min(1, d.confidence ?? 0)),
      evidence,
      ...(d.conflictNote ? { conflictNote: d.conflictNote } : {}),
      ...(d.missingPrompt ? { missingPrompt: d.missingPrompt } : {}),
    };

    if (itemSpec.type === "Radio") {
      const partRef = d.selectedPartShortId ? shortIndex.shortToRealPart[d.selectedPartShortId] : undefined;
      if (partRef && partRef.itemId === realItemId) {
        result.value = partRef.partId;
      } else {
        result.status = "missing";
      }
    } else if (itemSpec.type === "Checkbox") {
      const partIds = [
        ...new Set(
          (d.selectedPartShortIds ?? [])
            .map((sp) => shortIndex.shortToRealPart[sp])
            .filter((ref): ref is { itemId: string; partId: string } =>
              Boolean(ref && ref.itemId === realItemId)
            )
            .map((ref) => ref.partId)
        ),
      ];
      result.value = partIds;
      if (partIds.length === 0 && result.status !== "missing") result.status = "missing";
    } else if (itemSpec.type === "Freetext") {
      if (d.freetextValue && d.freetextValue.trim().length > 0) {
        result.value = d.freetextValue.trim();
      } else {
        result.status = "missing";
      }
    } else if (itemSpec.type === "Image") {
      const imageItem = itemMetadataMap.get(realItemId);
      const imageParts: Record<string, string[]> = {};
      if (imageItem) {
        for (const p of imageItem.parts) {
          imageParts[p.id] = [];
        }
      }

      let assignedAny = false;
      for (const assign of d.imagePartAssignments ?? []) {
        const partRef = shortIndex.shortToRealPart[assign.partShortId];
        if (!partRef || partRef.itemId !== realItemId) continue;

        const maxAllowed =
          imageItem?.parts.find((p) => p.id === partRef.partId)?.maxAttachments ?? 10;
        const urls: string[] = [];
        for (const pIdx of assign.photoIndices ?? []) {
          const photo = photos[pIdx];
          if (!photo || urls.includes(photo.fileUrl)) continue;
          if (urls.length >= maxAllowed) break;
          urls.push(photo.fileUrl);
          usedPhotoUrls.add(photo.fileUrl);
          assignedAny = true;

          // Ensure assigned photo is also represented in evidence
          if (!result.evidence.some((e) => e.type === "photo" && e.fileUrl === photo.fileUrl)) {
            result.evidence.push({
              type: "photo",
              fileUrl: photo.fileUrl,
              fileName: photo.fileName,
              caption: photo.description,
              qualityIssues: buildQualityIssues(photo),
            });
          }
        }
        // Quality-aware slots: a "readable" slot keeps only clean shots when at least one exists
        // (e.g. the glare shot of a meter that was immediately retaken).
        const partTitle = imageItem?.parts.find((p) => p.id === partRef.partId)?.title ?? "";
        if (/readable/i.test(partTitle) && urls.length > 1) {
          const isDefective = (u: string) => {
            const q = photos.find((p) => p.fileUrl === u)?.quality;
            return Boolean(q && (q.hasGlare || q.isBlurry || q.tooDark));
          };
          const clean = urls.filter((u) => !isDefective(u));
          if (clean.length > 0 && clean.length < urls.length) urls.splice(0, urls.length, ...clean);
        }
        imageParts[partRef.partId] = urls;
      }

      result.imageParts = imageParts;
      if (!assignedAny && result.status !== "missing") {
        result.status = "missing";
      }
    }

    // 0%-hallucination guard: an answer with no evidence at all is not an answer.
    if (result.status !== "missing" && result.evidence.length === 0) {
      const draft = Array.isArray(result.value) ? "" : result.value;
      result.status = "missing";
      result.confidence = Math.min(result.confidence, 0.3);
      result.missingPrompt =
        result.missingPrompt ??
        (draft
          ? `Please confirm "${itemSpec.title}" (unverified AI draft: ${draft}).`
          : undefined);
    }

    if (result.status === "missing") {
      // A missing item carries no answer, only the question to ask.
      delete result.value;
      delete result.conflictNote;
      if (itemSpec.type === "Image") {
        result.imageParts = Object.fromEntries(Object.keys(result.imageParts ?? {}).map((k) => [k, []]));
      }
      result.missingPrompt = result.missingPrompt?.trim() || defaultMissingPrompt(itemSpec.type, itemSpec.title);
    } else {
      delete result.missingPrompt;
    }

    if (result.status === "conflict" && !result.conflictNote) {
      result.conflictNote = `Evidence disagrees for "${itemSpec.title}"; please review the cited photo and transcript.`;
    }

    mappedItems[realItemId] = result;
  }

  // Ensure every actionable item in the checklist has an entry (missing if omitted by LLM)
  for (const spec of shortIndex.items) {
    if (!mappedItems[spec.realId]) {
      mappedItems[spec.realId] = {
        itemId: spec.realId,
        status: "missing",
        confidence: 0,
        evidence: [],
        ...(spec.type === "Image"
          ? { imageParts: Object.fromEntries(spec.parts.map((p) => [p.realId, [] as string[]])) }
          : {}),
        missingPrompt: defaultMissingPrompt(spec.type, spec.title),
      };
    }
  }

  // Deterministically evaluate "Photo quality check" checkboxes from Stage 1 quality flags
  applyPhotoQualityCheckboxes(checklistTemplate, photos, mappedItems);

  // Enforce ConditionalAction visibility rules: hidden items are omitted
  const visibleItemIds = computeVisibleItemIds(checklistTemplate, mappedItems);
  const finalItems: Record<string, FilledItemResult> = {};
  for (const [id, val] of Object.entries(mappedItems)) {
    if (visibleItemIds.has(id)) {
      finalItems[id] = val;
    }
  }

  // Recalculate used photos after visibility pruning
  const finalUsedPhotos = new Set<string>();
  for (const res of Object.values(finalItems)) {
    if (res.imageParts) {
      for (const urls of Object.values(res.imageParts)) {
        for (const u of urls) finalUsedPhotos.add(u);
      }
    }
  }

  const unassignedPhotos = photos
    .filter((p) => !finalUsedPhotos.has(p.fileUrl))
    .map((p) => ({
      fileUrl: p.fileUrl,
      fileName: p.fileName,
      caption: p.description,
    }));

  const flags: PlannerFlag[] = (raw.flags ?? []).map((f, idx) => ({
    id: `flag_${idx + 1}`,
    level: f.level,
    category: f.category,
    title: f.title,
    description: f.description,
    evidence: buildEvidenceRefs(
      f.evidencePhotoIndices ?? [],
      f.evidenceClaimIndices ?? [],
      f.evidenceVoiceNoteIndices ?? [],
      photos,
      transcript,
      voiceNotes
    ),
  }));

  let filledCount = 0;
  let missingCount = 0;
  let conflictCount = 0;
  for (const res of Object.values(finalItems)) {
    if (res.status === "filled" || res.status === "verified") filledCount++;
    else if (res.status === "missing") missingCount++;
    else if (res.status === "conflict") conflictCount++;
  }

  return {
    runId,
    checklistTemplate,
    items: finalItems,
    flags,
    unassignedPhotos,
    stats: {
      filledCount,
      missingCount,
      conflictCount,
      durationMs: Date.now() - startedAtMs,
    },
  };
}
