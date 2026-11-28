import { GoogleGenAI, ThinkingLevel, type Part } from "@google/genai";

export { ThinkingLevel };

function envThinking(name: string, fallback?: ThinkingLevel): ThinkingLevel | undefined {
  const v = process.env[name]?.toUpperCase();
  return v && v in ThinkingLevel ? (v as ThinkingLevel) : fallback;
}

/**
 * Per-stage thinking depth (env-overridable, e.g. GEMINI_THINKING_JUDGE=LOW).
 * Eval A/B 2026-11-28 (3 visits, cached Stage 1): judge default 99.0% / 177 s · MEDIUM 97.7% / 178 s ·
 * LOW 95.4% / 51 s. So the judge keeps the model default; LOW is the "fast demo" switch.
 */
export const VISION_THINKING = envThinking("GEMINI_THINKING_VISION", ThinkingLevel.LOW);
export const TRANSCRIPT_THINKING = envThinking("GEMINI_THINKING_TRANSCRIPT", ThinkingLevel.LOW);
export const JUDGE_THINKING = envThinking("GEMINI_THINKING_JUDGE");

/**
 * Model IDs. Verified 2026-11-28: the hackathon key (prefix "AQ.") works with the plain
 * Gemini Developer API (`new GoogleGenAI({ apiKey })`); Vertex mode is blocked (403) and
 * gemini-2.5-* returns 404 for new users. Override with GEMINI_MODEL if needed.
 */
const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
export const VISION_MODEL = DEFAULT_MODEL;
export const TRANSCRIPT_MODEL = DEFAULT_MODEL;
export const JUDGE_MODEL = DEFAULT_MODEL;

let cachedClient: GoogleGenAI | null = null;

/**
 * Returns a shared GoogleGenAI client reading GEMINI_API_KEY from env.
 */
export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in the environment.");
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ apiKey });
  }
  return cachedClient;
}

/**
 * Runs async work across items with a bounded concurrency pool.
 */
export async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const poolSize = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: poolSize }, () => next()));
  return results;
}

/**
 * Parses a JSON response safely, stripping accidental markdown fences if any.
 */
export function parseJsonResponse<T>(rawText: string | undefined): T {
  if (!rawText) {
    throw new Error("Empty response from Gemini model.");
  }
  const trimmed = rawText.trim();
  const unfenced = trimmed
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  return JSON.parse(unfenced) as T;
}

function isRetryable(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /\b(429|500|502|503|504)\b|RESOURCE_EXHAUSTED|UNAVAILABLE|INTERNAL|DEADLINE|fetch failed|ECONNRESET|ETIMEDOUT|Unexpected (end|token)|JSON/i.test(
    msg
  );
}

/**
 * One structured-output Gemini call (responseMimeType=application/json + responseSchema)
 * with exponential-backoff retries on rate limits, transient errors and malformed JSON.
 */
export async function generateStructured<T>(params: {
  model: string;
  parts: Part[];
  responseSchema: object;
  temperature?: number;
  retries?: number;
  label?: string;
  maxOutputTokens?: number;
  /** Gemini 3.x thinking depth; omit for the model default. */
  thinkingLevel?: ThinkingLevel;
  /** Return an error message to reject (and retry) a syntactically valid but incomplete answer. */
  validate?: (value: T) => string | null;
}): Promise<T> {
  const {
    model,
    parts,
    responseSchema,
    temperature = 0.1,
    retries = 3,
    label = "gemini",
    maxOutputTokens = 32768,
    thinkingLevel,
    validate,
  } = params;
  const ai = getGeminiClient();
  let lastErr: unknown;
  let lastValid: T | undefined;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts }],
        config: {
          responseMimeType: "application/json",
          responseSchema,
          temperature,
          maxOutputTokens,
          ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
        },
      });
      const finish = response.candidates?.[0]?.finishReason;
      if (finish && finish !== "STOP") {
        throw new Error(`JSON incomplete: finishReason=${finish}`);
      }
      const value = parseJsonResponse<T>(response.text);
      const problem = validate?.(value);
      if (problem) {
        lastValid = value;
        throw new Error(`JSON incomplete: ${problem}`);
      }
      return value;
    } catch (err) {
      lastErr = err;
      if (attempt === retries || !isRetryable(err)) break;
      const delayMs = 800 * 2 ** attempt + Math.floor(Math.random() * 400);
      console.warn(`[${label}] attempt ${attempt + 1} failed, retrying in ${delayMs}ms:`, String(err).slice(0, 200));
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  // Every attempt failed validation: degrade to the last parseable answer rather than failing the run.
  if (lastValid !== undefined) {
    console.warn(`[${label}] returning last parseable answer after failed validation:`, String(lastErr).slice(0, 200));
    return lastValid;
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
