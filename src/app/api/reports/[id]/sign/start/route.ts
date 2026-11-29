import { NextResponse } from "next/server";
import { z } from "zod";
import { db, newId, now } from "@/lib/server/db";
import { jsonError, normalizePhone, readJson } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { accessibleReport, hasSignatureItems, signTargets } from "@/lib/server/reports";
import { ConfigError, cancelVerification, isDemoMode, maskPhone, startVerification } from "@/lib/server/vonage";

export const runtime = "nodejs";

const SIGN_TTL_MS = 10 * 60 * 1000;
const Body = z.object({
  itemIds: z.array(z.string().max(100)).max(100),
  phone: z.string().max(30).optional(),
  /** Full name of the customer / other person signing (not used for your own signatures). */
  signerName: z.string().trim().max(100).optional(),
});

/**
 * Starts signing: sends an SMS code. Your own signatures ("User") go to your account's phone;
 * customer/other signatures go to the number typed in. An empty itemIds list closes a report
 * whose checklist has no Signature items.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const row = accessibleReport(user, (await ctx.params).id);
  if (!row) return jsonError("Report not found.", 404);
  if (row.status !== "draft") return jsonError("This report is already closed.", 409);
  if (!row.result_json) return jsonError("Generate the checklist before signing.", 409);
  const body = await readJson(req, Body);
  if (body instanceof NextResponse) return body;

  let phone = user.phone;
  let signerName: string | null = null;
  if (body.itemIds.length === 0) {
    if (hasSignatureItems(row)) return jsonError("Sign the checklist’s signature fields instead.", 400);
  } else {
    const t = signTargets(row, body.itemIds);
    if ("error" in t) return jsonError(t.error ?? "Cannot sign.", 400);
    if (t.signer === "other") {
      const p = normalizePhone(body.phone ?? "");
      if (!p) return jsonError("Enter the signer’s phone number in international format.", 400);
      if (!body.signerName || body.signerName.length < 2) return jsonError("Enter the signer’s full name.", 400);
      phone = p;
      signerName = body.signerName;
    }
  }

  // One open request per report and user.
  const reportId = String(row.id);
  const old = db().prepare("SELECT verify_request_id FROM sign_requests WHERE report_id = ? AND user_id = ?").all(reportId, user.id);
  for (const o of old) await cancelVerification(o.verify_request_id as string);
  db().prepare("DELETE FROM sign_requests WHERE report_id = ? AND user_id = ?").run(reportId, user.id);

  let verifyId: string;
  try {
    verifyId = await startVerification(phone);
  } catch (err) {
    console.error("[sign/start] could not send code:", err);
    return jsonError(err instanceof ConfigError ? err.message : "Could not send the SMS code. Please try again.", 503);
  }

  const id = newId();
  db()
    .prepare(
      "INSERT INTO sign_requests (id, report_id, user_id, item_ids_json, phone, signer_name, verify_request_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(id, reportId, user.id, JSON.stringify(body.itemIds), phone, signerName, verifyId, now(), now() + SIGN_TTL_MS);
  return NextResponse.json({ signRequestId: id, phoneHint: maskPhone(phone), demo: isDemoMode() });
}
