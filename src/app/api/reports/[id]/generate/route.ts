import { NextResponse } from "next/server";
import { jsonError } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { accessibleReport } from "@/lib/server/reports";
import { generateReport } from "@/lib/server/generate";

export const runtime = "nodejs";
export const maxDuration = 300;

/** Runs the 4-stage copilot pipeline on the report's inputs and stores the filled checklist. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const row = accessibleReport(user, (await ctx.params).id);
  if (!row) return jsonError("Report not found.", 404);
  const out = await generateReport(String(row.id));
  if (!out.ok) return jsonError(out.error, 502);
  return NextResponse.json({ ok: true });
}
