import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/server/db";
import { readJson, jsonError } from "@/lib/server/http";
import { clearSessionCookie, createSession, currentSession, deleteSession, setSessionCookie } from "@/lib/server/session";
import { checkVerification } from "@/lib/server/vonage";

export const runtime = "nodejs";

const MAX_ATTEMPTS = 5;
const Body = z.object({ code: z.string().regex(/^\d{4,8}$/, "The code is 4–8 digits.") });

/** Step 2 of sign-in: the SMS code. */
export async function POST(req: Request) {
  const body = await readJson(req, Body);
  if (body instanceof NextResponse) return body;

  const current = await currentSession();
  const verifyRequestId = current?.session.verifyRequestId;
  if (!current || current.session.stage !== "otp" || !verifyRequestId) {
    return jsonError("Your sign-in expired. Please sign in again.", 401);
  }
  const { session, user } = current;

  const fail = (message: string, status: number) => {
    deleteSession(session.tokenHash);
    const res = jsonError(message, status);
    clearSessionCookie(res);
    return res;
  };

  if (session.otpAttempts >= MAX_ATTEMPTS) return fail("Too many wrong codes. Please sign in again.", 429);

  let outcome;
  try {
    outcome = await checkVerification(verifyRequestId, body.code);
  } catch (err) {
    console.error("[auth/verify] check failed:", err);
    return jsonError("Could not check the code right now. Please try again.", 503);
  }

  if (outcome === "expired") return fail("The code expired. Please sign in again.", 410);
  if (outcome === "wrong") {
    db().prepare("UPDATE sessions SET otp_attempts = otp_attempts + 1 WHERE token_hash = ?").run(session.tokenHash);
    const left = MAX_ATTEMPTS - session.otpAttempts - 1;
    if (left <= 0) return fail("Too many wrong codes. Please sign in again.", 429);
    return jsonError(`Wrong code. ${left} attempt${left === 1 ? "" : "s"} left.`, 400);
  }

  // Code ok: replace the pending session with a new token (no session fixation).
  deleteSession(session.tokenHash);
  const next = user.mustChangePassword ? "set_password" : "active";
  const { token, maxAgeSeconds } = createSession(user.id, next, null);
  const res = NextResponse.json({ next: next === "active" ? "done" : "set_password" });
  setSessionCookie(res, token, maxAgeSeconds);
  return res;
}
