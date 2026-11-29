/**
 * In-app voice transcriptions: the browser records a conversation, Gemini turns the audio into a
 * speaker-separated Transcript (the same shape as an imported transcript.json), and it is stored
 * per user so it can be picked later in the "New site visit" stepper. The audio itself is not kept.
 */
import { FileState, Type, createPartFromBase64, createPartFromUri, type Part } from "@google/genai";
import { db, newId, now, parseJson } from "./db";
import type { AppUser } from "./session";
import type { Transcript, TranscriptionDetail, TranscriptionSummary } from "@/lib/reportTypes";
import { TRANSCRIPT_MODEL, generateStructured, getGeminiClient, ThinkingLevel } from "@/lib/pipeline/geminiClient";

/** 16 kHz mono WAV is ~32 KB/s, so 30 minutes is ~58 MB. */
export const MAX_RECORDING_MS = 30 * 60 * 1000;
export const MAX_AUDIO_BYTES = 64 * 1024 * 1024;
/** Above this size the audio goes through the Gemini Files API instead of inline data (request limit ~20 MB). */
const INLINE_LIMIT_BYTES = 14 * 1024 * 1024;

type Row = Record<string, unknown>;

function toSummary(row: Row): TranscriptionSummary {
  const transcript = parseJson<Transcript>(row.transcript_json, { segments: [] });
  return {
    id: String(row.id),
    title: String(row.title),
    summary: String(row.summary ?? ""),
    language: row.language ? String(row.language) : null,
    durationMs: Number(row.duration_ms ?? 0),
    createdAt: Number(row.created_at),
    segmentCount: transcript.segments.length,
    speakerCount: new Set(transcript.segments.map((s) => s.speaker)).size,
  };
}

export function listTranscriptions(user: AppUser): TranscriptionSummary[] {
  const rows = db().prepare("SELECT * FROM transcriptions WHERE owner_id = ? ORDER BY created_at DESC").all(user.id) as Row[];
  return rows.map(toSummary);
}

export function getTranscription(user: AppUser, id: string): TranscriptionDetail | null {
  const row = db().prepare("SELECT * FROM transcriptions WHERE id = ? AND owner_id = ?").get(id, user.id) as Row | undefined;
  if (!row) return null;
  return { ...toSummary(row), transcript: parseJson<Transcript>(row.transcript_json, { segments: [] }) };
}

export function deleteTranscription(user: AppUser, id: string): boolean {
  const res = db().prepare("DELETE FROM transcriptions WHERE id = ? AND owner_id = ?").run(id, user.id);
  return Number(res.changes) > 0;
}

function saveTranscription(user: AppUser, t: { title: string; summary: string; language: string | null; durationMs: number; transcript: Transcript }): string {
  const id = newId();
  db()
    .prepare(
      `INSERT INTO transcriptions (id, owner_id, title, summary, language, duration_ms, transcript_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, user.id, t.title, t.summary, t.language, Math.round(t.durationMs), JSON.stringify(t.transcript), now());
  return id;
}

// ------------------------------------------------------------------ Gemini transcription

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    summary: { type: Type.STRING },
    language: { type: Type.STRING },
    segments: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          timeSeconds: { type: Type.NUMBER },
          speaker: { type: Type.STRING },
          text: { type: Type.STRING },
        },
        required: ["timeSeconds", "speaker", "text"],
      },
    },
  },
  required: ["title", "summary", "language", "segments"],
};

type RawTranscription = { title: string; summary: string; language: string; segments: { timeSeconds: number; speaker: string; text: string }[] };

const PROMPT = `Transcribe this audio recording of a technical site visit for solar PV / heat pump installations (a conversation between a consultant and a homeowner, or a consultant dictating notes).

Rules:
- Transcribe verbatim in the language that is spoken. Do not translate, summarise or invent words. Leave out filler sounds only ("ähm", "uh").
- Split into segments at every change of speaker and at natural sentence boundaries (one or a few sentences per segment).
- Label speakers "Speaker 1", "Speaker 2", ... in order of first appearance. Use the same label for the same voice throughout.
- timeSeconds is when the segment starts, in seconds from the beginning of the recording (decimals allowed), increasing.
- Keep numbers, units, brand names, meter numbers and model names exactly as said (e.g. "1ESY1160", "9,8 kWp", "Vaillant ecoTEC").
- title: a short name for this recording (max 60 characters) in the spoken language, e.g. the customer name and topic if mentioned.
- summary: one or two plain sentences in the spoken language describing what was discussed.
- language: the ISO 639-1 code of the main spoken language (e.g. "de", "en").
- If nothing intelligible is said, return an empty segments array.`;

/** Uploads large audio through the Files API and waits until Gemini has processed it. */
async function uploadedAudioPart(audio: Blob, mimeType: string): Promise<{ part: Part; cleanup: () => Promise<void> }> {
  const ai = getGeminiClient();
  let file = await ai.files.upload({ file: audio, config: { mimeType } });
  for (let i = 0; i < 60 && file.state === FileState.PROCESSING && file.name; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    file = await ai.files.get({ name: file.name });
  }
  if (file.state === FileState.FAILED || !file.uri) throw new Error("Gemini could not process the audio file.");
  const name = file.name;
  return {
    part: createPartFromUri(file.uri, file.mimeType ?? mimeType),
    cleanup: async () => {
      if (name) await ai.files.delete({ name }).catch(() => undefined);
    },
  };
}

export async function transcribeAudio(audio: Blob, mimeType: string): Promise<RawTranscription> {
  let audioPart: Part;
  let cleanup = async () => {};
  if (audio.size <= INLINE_LIMIT_BYTES) {
    audioPart = createPartFromBase64(Buffer.from(await audio.arrayBuffer()).toString("base64"), mimeType);
  } else {
    ({ part: audioPart, cleanup } = await uploadedAudioPart(audio, mimeType));
  }
  try {
    return await generateStructured<RawTranscription>({
      model: TRANSCRIPT_MODEL,
      parts: [audioPart, { text: PROMPT }],
      responseSchema,
      temperature: 0,
      label: "transcribe",
      maxOutputTokens: 65536,
      thinkingLevel: ThinkingLevel.LOW,
    });
  } finally {
    await cleanup();
  }
}

/** Transcribes the recording and stores it for the user. Returns the new transcription id. */
export async function createTranscriptionFromAudio(
  user: AppUser,
  input: { audio: Blob; mimeType: string; durationMs: number; title?: string },
): Promise<string> {
  const raw = await transcribeAudio(input.audio, input.mimeType);
  const segments = raw.segments
    .map((s) => ({ timeSeconds: Math.max(0, Number(s.timeSeconds) || 0), speaker: String(s.speaker || "Speaker 1").slice(0, 100), text: String(s.text ?? "").trim().slice(0, 10000) }))
    .filter((s) => s.text)
    .sort((a, b) => a.timeSeconds - b.timeSeconds)
    .slice(0, 10000);
  const title = (input.title?.trim() || raw.title?.trim() || "Recording").slice(0, 200);
  return saveTranscription(user, {
    title,
    summary: String(raw.summary ?? "").trim().slice(0, 1000),
    language: raw.language ? String(raw.language).slice(0, 10) : null,
    durationMs: Math.min(input.durationMs, MAX_RECORDING_MS),
    transcript: { meetingName: title, segments },
  });
}
