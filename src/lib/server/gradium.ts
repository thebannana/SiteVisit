/**
 * Gradium text-to-speech (https://docs.gradium.ai, POST /api/speech/tts).
 * Male flagship voices: Warren (en-US) and Arne (de-DE); override with GRADIUM_VOICE_EN / _DE.
 */
import type { Locale } from "@/i18n/dictionary";

const DEFAULT_VOICES: Record<Locale, string> = { en: "2rvLkgYrTjtRKncj", de: "SKaMrKh4pNVD5dLg" };
const TIMEOUT_MS = 20_000;
/** The free plan allows 1,500 characters per request; summaries stay well below. */
export const MAX_TTS_CHARS = 1400;

export class GradiumUnavailable extends Error {}

/** REST base URL: GRADIUM_API_URL, else derived from GRADIUM_WS_URL, else the global endpoint. */
function baseUrl() {
  const explicit = process.env.GRADIUM_API_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const ws = process.env.GRADIUM_WS_URL?.trim();
  if (ws) {
    const u = new URL(ws.replace(/^ws/, "http"));
    return `${u.protocol}//${u.host}/api`;
  }
  return "https://api.gradium.ai/api";
}

/** Returns WAV audio (48 kHz, 16-bit mono) for the text. */
export async function synthesizeSpeech(text: string, locale: Locale): Promise<ArrayBuffer> {
  const apiKey = process.env.GRADIUM_API_KEY?.trim();
  if (!apiKey) throw new GradiumUnavailable("Gradium is not configured (GRADIUM_API_KEY).");
  if (process.env.DEMO_FALLBACK === "true") throw new GradiumUnavailable("Voice summary is off in demo mode.");

  const voiceId = (locale === "de" ? process.env.GRADIUM_VOICE_DE : process.env.GRADIUM_VOICE_EN)?.trim() || DEFAULT_VOICES[locale];
  const res = await fetch(`${baseUrl()}/speech/tts`, {
    method: "POST",
    headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      text: text.slice(0, MAX_TTS_CHARS),
      voice_id: voiceId,
      output_format: "wav",
      only_audio: true,
      // Slightly lower temperature: steadier, clearer delivery for a factual summary.
      json_config: JSON.stringify({ temp: 0.5 }),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    throw new Error(`Gradium TTS failed (HTTP ${res.status})${detail ? `: ${detail}` : ""}`);
  }
  return res.arrayBuffer();
}
