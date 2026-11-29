import { NextResponse } from "next/server";
import { jsonError } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { MAX_AUDIO_BYTES, MAX_RECORDING_MS, createTranscriptionFromAudio, listTranscriptions } from "@/lib/server/transcriptions";

export const runtime = "nodejs";
export const maxDuration = 300;

/** The signed-in user's recorded transcriptions, newest first. */
export async function GET() {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  return NextResponse.json({ transcriptions: listTranscriptions(user) });
}

const AUDIO_TYPES = new Set(["audio/wav", "audio/x-wav", "audio/wave", "audio/webm", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/aac", "audio/flac"]);

/**
 * Transcribes a recording made in the app (multipart: audio file, durationMs, title?) with Gemini
 * and saves it. Returns { id }.
 */
export async function POST(req: Request) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError("Could not read the upload.", 400);
  }
  const audio = form.get("audio");
  if (!audio || typeof audio === "string") return jsonError("No recording received.", 400);
  const mimeType = (audio.type || "audio/wav").split(";")[0].trim().toLowerCase();
  if (!AUDIO_TYPES.has(mimeType)) return jsonError("Unsupported audio format.", 400);
  if (audio.size === 0) return jsonError("The recording is empty.", 400);
  if (audio.size > MAX_AUDIO_BYTES) return jsonError("The recording is too long (at most 30 minutes).", 400);

  const durationMs = Math.max(0, Math.min(Number(form.get("durationMs")) || 0, MAX_RECORDING_MS));
  const title = String(form.get("title") ?? "").trim().slice(0, 200) || undefined;

  try {
    const id = await createTranscriptionFromAudio(user, { audio, mimeType, durationMs, title });
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    console.error("POST /api/transcriptions failed:", err);
    return jsonError("The recording could not be transcribed. Please try again.", 502);
  }
}
