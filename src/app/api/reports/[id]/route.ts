import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, readJson } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { accessibleReport, deleteReport, isGenerating, toDetail, updateItems } from "@/lib/server/reports";
import { deleteReportRuns } from "@/lib/integrations/clickhouse";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const row = accessibleReport(user, (await ctx.params).id);
  if (!row) return jsonError("Report not found.", 404);
  return NextResponse.json({ report: toDetail(row), generating: isGenerating(String(row.id)) });
}

const Change = z.object({
  value: z.union([z.string().max(5000), z.array(z.string().max(100)).max(200), z.null()]).optional(),
  imageParts: z.record(z.string().max(100), z.array(z.string().max(500)).max(50)).optional(),
});
const PatchBody = z.object({ changes: z.record(z.string().max(100), Change) });

/** Saves the user's edits to checklist items (drafts only; signed sections are locked). */
export async function PATCH(req: Request, ctx: Ctx) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const row = accessibleReport(user, (await ctx.params).id);
  if (!row) return jsonError("Report not found.", 404);
  const body = await readJson(req, PatchBody);
  if (body instanceof NextResponse) return body;
  const out = updateItems(row, body.changes);
  if ("error" in out) return jsonError(out.error, out.status);
  return NextResponse.json({ items: out.items });
}

/** Deletes a draft (closed reports are kept). */
export async function DELETE(_req: Request, ctx: Ctx) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const row = accessibleReport(user, (await ctx.params).id);
  if (!row) return jsonError("Report not found.", 404);
  if (row.status !== "draft") return jsonError("Closed reports can’t be deleted.", 409);
  if (isGenerating(String(row.id))) return jsonError("Wait until generation has finished.", 409);
  await deleteReport(String(row.id));
  // Remove the report's pipeline runs from telemetry too, so analytics only reflect existing reports.
  await deleteReportRuns(String(row.id));
  return NextResponse.json({ ok: true });
}
