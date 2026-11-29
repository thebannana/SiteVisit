import { NextResponse } from "next/server";
import { isLocale, type Locale } from "@/i18n/dictionary";
import { getLocale } from "@/i18n/server";
import { jsonError } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { accessibleReport, toDetail } from "@/lib/server/reports";
import { buildSpokenSummary } from "@/lib/server/spokenSummary";
import { GradiumUnavailable, synthesizeSpeech } from "@/lib/server/gradium";

export const runtime = "nodejs";

// Same report state + language → same audio, so replays don't spend Gradium credits.
const CACHE_LIMIT = 20;
const g = globalThis as unknown as { __summaryAudio?: Map<string, { audio: ArrayBuffer; text: string }> };
const cache = (g.__summaryAudio ??= new Map());

/**
 * GET /api/reports/:id/summary-audio?lang=en|de
 * Reads a short summary of the report aloud with Gradium. Returns audio/wav; the spoken text is in
 * the X-Summary-Text header (URI-encoded) so the UI can show it as a caption.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const row = accessibleReport(user, (await ctx.params).id);
  if (!row) return jsonError("Report not found.", 404);

  const lang = new URL(req.url).searchParams.get("lang");
  const locale: Locale = isLocale(lang) ? lang : await getLocale();
  const key = `${String(row.id)}:${String(row.updated_at)}:${locale}`;

  let entry = cache.get(key);
  if (!entry) {
    const text = buildSpokenSummary(toDetail(row), locale);
    try {
      entry = { audio: await synthesizeSpeech(text, locale), text };
    } catch (err) {
      if (err instanceof GradiumUnavailable) return jsonError(err.message, 503);
      console.error("[summary-audio] Gradium error:", err);
      return jsonError("The voice summary is not available right now.", 502);
    }
    cache.set(key, entry);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  }

  return new NextResponse(entry.audio, {
    headers: {
      "Content-Type": "audio/wav",
      "Cache-Control": "private, no-store",
      "X-Summary-Text": encodeURIComponent(entry.text),
    },
  });
}
