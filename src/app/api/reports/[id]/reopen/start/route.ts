import { NextResponse } from "next/server";
import { z } from "zod";
import { db, newId, now } from "@/lib/server/db";
import { jsonError, readJson } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { accessibleReport, canReopen } from "@/lib/server/reports";
import { ConfigError, cancelVerification, isDemoMode, maskPhone, startVerification } from "@/lib/server/vonage";

export const runtime = "nodejs";

const TTL_MS = 10 * 60 * 1000;
const Body = z.object({
  reason: z.string().trim().min(5, "Say briefly why the report is being reopened (at least 5 characters).").max(500),
});

/**
 * Step 1 of reopening a closed report (owner or admin): records the reason and texts a code to
 * the phone on the reopening user's account.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const row = accessibleReport(user, (await ctx.params).id);
  if (!row) return jsonError("Report not found.", 404);
  if (!canReopen(user, row)) return jsonError("Only closed reports can be reopened.", 409);
  const body = await readJson(req, Body);
  if (body instanceof NextResponse) return body;

  const reportId = String(row.id);
  const old = db().prepare("SELECT verify_request_id FROM reopen_requests WHERE report_id = ? AND user_id = ?").all(reportId, user.id);
  for (const o of old) await cancelVerification(o.verify_request_id as string);
  db().prepare("DELETE FROM reopen_requests WHERE report_id = ? AND user_id = ?").run(reportId, user.id);

  let verifyId: string;
  try {
    verifyId = await startVerification(user.phone);
  } catch (err) {
    console.error("[reopen/start] could not send code:", err);
    return jsonError(err instanceof ConfigError ? err.message : "Could not send the SMS code. Please try again.", 503);
  }

  const id = newId();
  db()
    .prepare("INSERT INTO reopen_requests (id, report_id, user_id, reason, verify_request_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(id, reportId, user.id, body.reason, verifyId, now(), now() + TTL_MS);
  return NextResponse.json({ reopenRequestId: id, phoneHint: maskPhone(user.phone), demo: isDemoMode() });
}
