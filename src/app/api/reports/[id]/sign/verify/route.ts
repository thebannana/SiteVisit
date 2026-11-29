import { NextResponse } from "next/server";
import { z } from "zod";
import { db, now, parseJson } from "@/lib/server/db";
import { jsonError, readJson } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import {
  accessibleReport,
  addReportEvent,
  closeWithoutSignatureItems,
  getReportRow,
  hasSignatureItems,
  recordSignatures,
  signTargets,
  toDetail,
} from "@/lib/server/reports";
import type { SignatureEntry, SignerRole } from "@/lib/reportTypes";
import { checkVerification, maskPhone } from "@/lib/server/vonage";

export const runtime = "nodejs";

const MAX_ATTEMPTS = 5;
const Body = z.object({
  signRequestId: z.string().max(100),
  code: z.string().regex(/^\d{4,8}$/, "The code is 4–8 digits."),
});

/** Checks the SMS code and records the signatures. The report closes once all are signed. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const row = accessibleReport(user, (await ctx.params).id);
  if (!row) return jsonError("Report not found.", 404);
  const body = await readJson(req, Body);
  if (body instanceof NextResponse) return body;

  const reportId = String(row.id);
  const reqRow = db().prepare("SELECT * FROM sign_requests WHERE id = ? AND report_id = ? AND user_id = ?").get(body.signRequestId, reportId, user.id);
  if (!reqRow || Number(reqRow.expires_at) < now()) return jsonError("The code expired. Request a new one.", 410);
  const drop = () => db().prepare("DELETE FROM sign_requests WHERE id = ?").run(body.signRequestId);
  if (Number(reqRow.attempts) >= MAX_ATTEMPTS) {
    drop();
    return jsonError("Too many wrong codes. Request a new one.", 429);
  }

  let outcome;
  try {
    outcome = await checkVerification(String(reqRow.verify_request_id), body.code);
  } catch (err) {
    console.error("[sign/verify] check failed:", err);
    return jsonError("Could not check the code right now. Please try again.", 503);
  }
  if (outcome === "expired") {
    drop();
    return jsonError("The code expired. Request a new one.", 410);
  }
  if (outcome === "wrong") {
    db().prepare("UPDATE sign_requests SET attempts = attempts + 1 WHERE id = ?").run(body.signRequestId);
    const left = MAX_ATTEMPTS - Number(reqRow.attempts) - 1;
    if (left <= 0) drop();
    return jsonError(left > 0 ? `Wrong code. ${left} attempt${left === 1 ? "" : "s"} left.` : "Too many wrong codes. Request a new one.", 400);
  }
  drop();

  // Re-check against the current report state (it may have changed while the SMS was out).
  const fresh = getReportRow(reportId);
  if (!fresh || fresh.status !== "draft") return jsonError("This report is already closed.", 409);
  const itemIds = parseJson<string[]>(reqRow.item_ids_json, []);

  const actor = { id: user.id, name: `${user.firstName} ${user.lastName}` };
  if (itemIds.length === 0) {
    if (hasSignatureItems(fresh)) return jsonError("Sign the checklist’s signature fields instead.", 409);
    closeWithoutSignatureItems(reportId);
    addReportEvent(reportId, actor, "closed");
  } else {
    const t = signTargets(fresh, itemIds);
    if ("error" in t) return jsonError(t.error ?? "Cannot sign.", 409);
    const signedAt = new Date().toISOString();
    const phoneHint = maskPhone(String(reqRow.phone));
    const entries: Record<string, SignatureEntry> = {};
    for (const s of t.targets) {
      const signerRole: SignerRole = t.signer === "user" ? "consultant" : s.item.signingPersonType === "Customer" ? "customer" : "other";
      const signerName = t.signer === "user" ? actor.name : String(reqRow.signer_name ?? "") || "Customer";
      entries[s.item.id] = { signedAt, signerName, signerRole, phoneHint, segmentKey: s.segmentKey };
    }
    const first = Object.values(entries)[0];
    addReportEvent(reportId, actor, "signed", null, {
      signerName: first.signerName,
      signerRole: first.signerRole,
      phoneHint,
      fields: t.targets.map((s) => s.item.title),
    });
    if (recordSignatures(reportId, entries).closed) addReportEvent(reportId, actor, "closed");
  }

  return NextResponse.json({ report: toDetail(getReportRow(reportId)!) });
}
