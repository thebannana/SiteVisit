import { NextResponse } from "next/server";
import { z } from "zod";
import { db, now } from "@/lib/server/db";
import { readJson, jsonError } from "@/lib/server/http";
import { DUMMY_HASH, verifyPassword } from "@/lib/server/passwords";
import { createSession, setSessionCookie } from "@/lib/server/session";
import { ConfigError, cancelVerification, isDemoMode, maskPhone, startVerification } from "@/lib/server/vonage";

export const runtime = "nodejs";

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
const GENERIC = "Wrong username or password.";

const Body = z.object({
  username: z.string().trim().min(1, "Enter your username or email.").max(200),
  password: z.string().min(1, "Enter your password.").max(200),
});

/** Step 1 of sign-in: username/email + password. On success an SMS code is sent to the user's phone. */
export async function POST(req: Request) {
  const body = await readJson(req, Body);
  if (body instanceof NextResponse) return body;

  const user = db().prepare("SELECT * FROM users WHERE username = ? OR email = ?").get(body.username, body.username);
  if (!user) {
    verifyPassword(body.password, DUMMY_HASH); // same timing as a wrong password
    return jsonError(GENERIC, 401);
  }

  const userId = String(user.id);
  const lockedUntil = Number(user.locked_until ?? 0);
  if (lockedUntil > now()) {
    const minutes = Math.ceil((lockedUntil - now()) / 60000);
    return jsonError(`Too many failed attempts. Try again in ${minutes} min.`, 429);
  }

  if (!verifyPassword(body.password, String(user.password_hash))) {
    const failures = Number(user.failed_logins) + 1;
    if (failures >= MAX_FAILURES) {
      db().prepare("UPDATE users SET failed_logins = 0, locked_until = ? WHERE id = ?").run(now() + LOCK_MS, userId);
    } else {
      db().prepare("UPDATE users SET failed_logins = ? WHERE id = ?").run(failures, userId);
    }
    return jsonError(GENERIC, 401);
  }

  const tempExpiry = Number(user.temp_password_expires_at ?? 0);
  if (Number(user.must_change_password) === 1 && tempExpiry && tempExpiry < now()) {
    return jsonError("Your temporary password has expired. Ask an admin to send you a new one.", 401);
  }

  db().prepare("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?").run(userId);

  // Drop half-finished logins for this user (and free their phone number at Vonage).
  const pending = db().prepare("SELECT token_hash, verify_request_id FROM sessions WHERE user_id = ? AND stage != 'active'").all(userId);
  for (const p of pending) await cancelVerification(p.verify_request_id as string | null);
  db().prepare("DELETE FROM sessions WHERE user_id = ? AND stage != 'active'").run(userId);

  let requestId: string;
  try {
    requestId = await startVerification(String(user.phone));
  } catch (err) {
    console.error("[auth/login] could not send code:", err);
    return jsonError(err instanceof ConfigError ? err.message : "Could not send the SMS code. Please try again.", 503);
  }

  const { token, maxAgeSeconds } = createSession(userId, "otp", requestId);
  const res = NextResponse.json({ next: "otp", phoneHint: maskPhone(String(user.phone)), demo: isDemoMode() });
  setSessionCookie(res, token, maxAgeSeconds);
  return res;
}
