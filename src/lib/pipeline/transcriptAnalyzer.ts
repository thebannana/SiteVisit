import { Type } from "@google/genai";
import { generateStructured, TRANSCRIPT_MODEL, TRANSCRIPT_THINKING } from "./geminiClient";
import type {
  ExtractedClaim,
  SpeakerRoleAssignment,
  TranscriptAnalysis,
  TranscriptInput,
  TranscriptSegmentInput,
  VoiceNoteInput,
} from "./types";

const transcriptResponseSchema = {
  type: Type.OBJECT,
  properties: {
    speakerRoles: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          speaker: { type: Type.STRING },
          role: {
            type: Type.STRING,
            enum: ["Consultant", "Homeowner", "ReferenceVideo", "Other"],
          },
          rationale: { type: Type.STRING },
        },
        required: ["speaker", "role", "rationale"],
      },
    },
    claims: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          topic: { type: Type.STRING },
          domain: {
            type: Type.STRING,
            enum: ["pv", "roof", "meter", "heating", "building", "grid", "customer"],
          },
          normalizedValue: { type: Type.STRING },
          speaker: { type: Type.STRING },
          speakerRole: { type: Type.STRING, enum: ["Consultant", "Homeowner"] },
          segmentIndex: { type: Type.INTEGER },
          timeSeconds: { type: Type.NUMBER },
          quote: { type: Type.STRING },
          confidence: { type: Type.NUMBER },
          isRoughGuess: { type: Type.BOOLEAN },
        },
        required: [
          "topic",
          "domain",
          "normalizedValue",
          "speaker",
          "speakerRole",
          "segmentIndex",
          "timeSeconds",
          "quote",
          "confidence",
          "isRoughGuess",
        ],
      },
    },
  },
  required: ["speakerRoles", "claims"],
};

type RawClaim = Omit<ExtractedClaim, "claimIndex">;
type RawAnalysis = { speakerRoles: SpeakerRoleAssignment[]; claims: RawClaim[] };

function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** Lower-case, strip punctuation and collapse whitespace so quote matching ignores formatting. */
export function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Makes sure a claim's quote really is verbatim transcript text. Gemini sometimes cites the
 * neighbouring segment or paraphrases; we re-anchor to the segment that contains the quote
 * (searching ±3 segments), else fall back to the cited segment's full text.
 */
function anchorQuote(
  claim: RawClaim,
  segments: TranscriptSegmentInput[]
): { segmentIndex: number; quote: string; verbatim: boolean } {
  const needle = normalizeForMatch(claim.quote);
  const start = Math.max(0, claim.segmentIndex - 3);
  const end = Math.min(segments.length - 1, claim.segmentIndex + 3);
  const order = [claim.segmentIndex];
  for (let d = 1; d <= 3; d++) order.push(claim.segmentIndex - d, claim.segmentIndex + d);

  if (needle.length > 0) {
    for (const idx of order) {
      if (idx < start || idx > end) continue;
      if (normalizeForMatch(segments[idx].text).includes(needle)) {
        return { segmentIndex: idx, quote: claim.quote.trim(), verbatim: true };
      }
    }
  }
  return {
    segmentIndex: claim.segmentIndex,
    quote: segments[claim.segmentIndex].text,
    verbatim: false,
  };
}

/**
 * Stage 2: Identifies Consultant vs Homeowner speaker roles and extracts
 * timestamped technical & customer claims with verbatim quotes.
 */
export async function runTranscriptAnalysis(
  transcript?: TranscriptInput,
  voiceNotes: VoiceNoteInput[] = []
): Promise<TranscriptAnalysis> {
  const meetingName = transcript?.meetingName ?? "Site Visit";
  const segments = transcript?.segments ?? [];

  if (segments.length === 0) {
    return { meetingName, speakerRoles: [], claims: [] };
  }

  const formattedSegments = segments
    .map(
      (seg, idx) =>
        `[${idx} | ${seg.timeSeconds.toFixed(1)}s (${formatTime(seg.timeSeconds)})] ${seg.speaker}: ${seg.text}`
    )
    .join("\n");

  const voiceSection =
    voiceNotes.length > 0
      ? `\n\nLIVE CONSULTANT VOICE NOTES (for context):\n${voiceNotes
          .map((v, idx) => `[VN_${idx} | ${v.timestamp}] ${v.quote}`)
          .join("\n")}`
      : "";

  const speakerLabels = [...new Set(segments.map((s) => s.speaker))];

  const prompt = `You are Stage 2 (Transcript Role & Fact Extractor) for a Reonic PV + Heat Pump technical site visit.
Transcripts only label speakers as "Speaker 1", "Speaker 2", etc. Labels present: ${speakerLabels.join(", ")}.

STEP A — Infer Speaker Roles (return one entry for EVERY label above):
- "Consultant": the energy advisor/sales consultant who measures, takes photos, flies the drone, reads meter numbers, explains § 14a EnWG / installation / prices.
- "Homeowner": residents, spouses or family members answering questions about the house, bills and wishes (there can be more than one homeowner).
- "ReferenceVideo": a recorded customer testimonial/video clip played during the visit (speaks about "our" past project, not this house).
- "Other": anyone else.

STEP B — Extract Structured Technical & Customer Claims:
Extract every relevant technical/planning fact into claims[], referencing the EXACT integer segmentIndex and timeSeconds from the [index | ...] prefix.
"quote" MUST be copied character-for-character from that one segment's text (a contiguous substring, no paraphrasing, no merging of segments).
"topic" and "normalizedValue" are always written in English (concise, with units, e.g. "door 71 cm wide x 198 cm high", "hallway under the basement stairs"), whatever language is spoken.
Pay special attention to:
- PV wishes: desired kWp, smart energy management, installation timeline, competing offers, wallbox/EV, battery/backup wishes, or an explicit decision NOT to do PV now.
- Building & scaffolding: listed/heritage protection, ownership status, scaffolding feasibility & sides, roof pitch (drone/invoice measurements vs rough guesses!), tile type (homeowner guess vs consultant visual/spare-tile ID!), roof areas to cover vs exclude.
- Electrical / Meter cabinet: active meter count, meter serial numbers (1ESY..., 1EBZ..., 1EMH..., 1ITR...), 1.8.0 & 2.8.0 readings, meter location, cabinet condition & replacement needed, meter merging, meter swap needed, photo glare retakes.
- Grid registration (§ 14a EnWG): Module 1 vs Module 2, EEBUS vs relay control box, separate heat-pump meter yes/no, existing PV/balcony solar (kWp, inverter, year), property type, customer date of birth (and whose), power of attorney status.
- Heat pump: hot water supply (storage tank, solar tank, instantaneous/under-sink water heater), solar thermal presence & state, existing boiler (fuel, brand, model, year, kW), narrowest door/stair passage & lowest ceiling/beam height, boiler-room ceiling height (< 2.10 m needs low tank), core hole / wall thickness, outdoor unit location, distance to neighbour (measured value!), R290 propane clearance (1 m from drainage shaft).

Set isRoughGuess = true whenever a speaker is guessing ("I'd say 80", "beaver tails I think", "about 25 degrees", "ten, twelve metres?") rather than stating a measured/verified fact. When a later measurement corrects a guess, extract BOTH claims. Ignore small talk and ReferenceVideo speech.`;

  const parsed = await generateStructured<RawAnalysis>({
    model: TRANSCRIPT_MODEL,
    parts: [
      {
        text: `${prompt}\n\nMEETING: ${meetingName}\n\nTRANSCRIPT:\n${formattedSegments}${voiceSection}`,
      },
    ],
    responseSchema: transcriptResponseSchema,
    label: "transcript",
    thinkingLevel: TRANSCRIPT_THINKING,
  });

  const roleBySpeaker = new Map<string, SpeakerRoleAssignment["role"]>();
  for (const r of parsed.speakerRoles ?? []) roleBySpeaker.set(r.speaker.trim(), r.role);

  const claims: ExtractedClaim[] = [];
  for (const c of parsed.claims ?? []) {
    if (!Number.isInteger(c.segmentIndex) || c.segmentIndex < 0 || c.segmentIndex >= segments.length) continue;

    const anchored = anchorQuote(c, segments);
    const seg = segments[anchored.segmentIndex];

    // Role comes from the Step A speaker map, not from the per-claim guess, so it is consistent.
    const mappedRole = roleBySpeaker.get(seg.speaker);
    if (mappedRole === "ReferenceVideo" || mappedRole === "Other") continue;
    const speakerRole = mappedRole ?? c.speakerRole;

    claims.push({
      ...c,
      claimIndex: claims.length,
      speaker: seg.speaker,
      speakerRole,
      segmentIndex: anchored.segmentIndex,
      timeSeconds: seg.timeSeconds,
      quote: anchored.quote,
      confidence: Math.max(0, Math.min(1, (c.confidence ?? 0.5) * (anchored.verbatim ? 1 : 0.7))),
    });
  }

  return { meetingName, speakerRoles: parsed.speakerRoles ?? [], claims };
}
