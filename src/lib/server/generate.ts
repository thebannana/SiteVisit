/**
 * Runs the 4-stage copilot pipeline for a report. Kept apart from reports.ts so pages that only
 * list or show reports don't load the Gemini / Tavily / ClickHouse clients.
 */
import fs from "node:fs/promises";
import { enrichFlagsWithTavily } from "@/lib/integrations/tavily";
import { logRunResult } from "@/lib/integrations/clickhouse";
import { runSiteVisitPipeline } from "@/lib/pipeline/runPipeline";
import { db, now, parseJson } from "./db";
import { generatingReports, getReportRow, photoPath, toDetail } from "./reports";

// ---------------------------------------------------------------------------------------------
// Generating (runs the 4-stage pipeline)

export async function generateReport(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (generatingReports.has(id)) return { ok: false, error: "This report is already being generated." };
  const row = getReportRow(id);
  if (!row) return { ok: false, error: "Report not found." };
  if (row.status !== "draft") return { ok: false, error: "Closed reports can’t be regenerated." };
  if (Object.keys(parseJson<Record<string, unknown>>(row.signatures_json, {})).length > 0) {
    return { ok: false, error: "This report already has signatures, so it can’t be regenerated." };
  }

  generatingReports.add(id);
  try {
    const detail = toDetail(row);
    const photos = await Promise.all(
      detail.photos.map(async (p) => {
        const stored = decodeURIComponent(p.url.split("/").pop() ?? "");
        const resolved = photoPath(id, stored);
        if (!resolved) throw new Error(`Photo ${p.fileName} is missing.`);
        const buf = await fs.readFile(resolved.file);
        return { fileName: p.fileName, fileUrl: p.url, base64: buf.toString("base64"), mimeType: resolved.mime };
      }),
    );

    const { result } = await runSiteVisitPipeline(
      {
        runId: `run_${id.slice(0, 8)}_${Date.now().toString(36)}`,
        checklistTemplate: detail.checklist,
        photos,
        transcript: detail.transcript ?? undefined,
        voiceNotes: detail.voiceNotes,
      },
      { enrichWithTavily: enrichFlagsWithTavily, logToClickHouse: logRunResult },
    );

    db()
      .prepare("UPDATE reports SET result_json = ?, items_json = ?, run_error = NULL, updated_at = ? WHERE id = ?")
      .run(JSON.stringify(result), JSON.stringify(result.items), now(), id);
    return { ok: true };
  } catch (err) {
    // Full details (stack, upstream API errors) stay in the server log only.
    console.error(`[reports] generation failed for ${id}:`, err);
    const message = "The AI could not process this visit. Please try again; if it keeps failing, check the server log.";
    db().prepare("UPDATE reports SET run_error = ?, updated_at = ? WHERE id = ?").run(message.slice(0, 1000), now(), id);
    return { ok: false, error: message };
  } finally {
    generatingReports.delete(id);
  }
}

