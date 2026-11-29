import { NextResponse } from "next/server";
import { z } from "zod";
import { db, now } from "@/lib/server/db";
import { jsonError, readJson } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { accessibleReport, canReopen, getReportRow, reopenReport, toDetail } from "@/lib/server/reports";
import { checkVerification } from "@/lib/server/vonage";

export const runtime = "nodejs";

const MAX_ATTEMPTS = 5;
const Body = z.object({
  reopenRequestId: z.string().max(100),
  code: z.string().regex(/^\d{4,8}$/, "The code is 4–8 digits."),
});

/** Step 2: checks the SMS code, then reopens the report (signatures removed, kept in history). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const row = accessibleReport(user, (await ctx.params).id);
  if (!row) return jsonError("Report not found.", 404);
  const body = await readJson(req, Body);
  if (body instanceof NextResponse) return body;

  const reportId = String(row.id);
  const reqRow = db().prepare("SELECT * FROM reopen_requests WHERE id = ? AND report_id = ? AND user_id = ?").get(body.reopenRequestId, reportId, user.id);
  if (!reqRow || Number(reqRow.expires_at) < now()) return jsonError("The code expired. Request a new one.", 410);
  const drop = () => db().prepare("DELETE FROM reopen_requests WHERE id = ?").run(body.reopenRequestId);
  if (Number(reqRow.attempts) >= MAX_ATTEMPTS) {
    drop();
    return jsonError("Too many wrong codes. Request a new one.", 429);
  }

  let outcome;
  try {
    outcome = await checkVerification(String(reqRow.verify_request_id), body.code);
  } catch (err) {
    console.error("[reopen/verify] check failed:", err);
    return jsonError("Could not check the code right now. Please try again.", 503);
  }
  if (outcome === "expired") {
    drop();
    return jsonError("The code expired. Request a new one.", 410);
  }
  if (outcome === "wrong") {
    db().prepare("UPDATE reopen_requests SET attempts = attempts + 1 WHERE id = ?").run(body.reopenRequestId);
    const left = MAX_ATTEMPTS - Number(reqRow.attempts) - 1;
    if (left <= 0) drop();
    return jsonError(left > 0 ? `Wrong code. ${left} attempt${left === 1 ? "" : "s"} left.` : "Too many wrong codes. Request a new one.", 400);
  }
  drop();

  const fresh = getReportRow(reportId);
  if (!fresh || !canReopen(user, fresh)) return jsonError("This report is no longer closed.", 409);
  reopenReport(reportId, user, String(reqRow.reason));
  return NextResponse.json({ report: toDetail(getReportRow(reportId)!) });
}
