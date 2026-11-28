import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/server/db";
import { readJson, jsonError } from "@/lib/server/http";
import { hashPassword, passwordProblem, verifyPassword } from "@/lib/server/passwords";
import { createSession, currentSession, deleteSessionsForUser, setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

const Body = z.object({ password: z.string().max(200), confirm: z.string().max(200) });

/** Step 3 (first login only): replace the temporary password with the user's own. */
export async function POST(req: Request) {
  const body = await readJson(req, Body);
  if (body instanceof NextResponse) return body;

  const current = await currentSession();
  if (!current || current.session.stage !== "set_password") return jsonError("Your sign-in expired. Please sign in again.", 401);

  if (body.password !== body.confirm) return jsonError("The two passwords don’t match.", 400);
  const problem = passwordProblem(body.password);
  if (problem) return jsonError(problem, 400);

  const row = db().prepare("SELECT password_hash FROM users WHERE id = ?").get(current.user.id);
  if (row && verifyPassword(body.password, String(row.password_hash))) {
    return jsonError("Choose a new password, not the temporary one.", 400);
  }

  db()
    .prepare("UPDATE users SET password_hash = ?, must_change_password = 0, temp_password_expires_at = NULL WHERE id = ?")
    .run(hashPassword(body.password), current.user.id);

  deleteSessionsForUser(current.user.id);
  const { token, maxAgeSeconds } = createSession(current.user.id, "active", null);
  const res = NextResponse.json({ next: "done" });
  setSessionCookie(res, token, maxAgeSeconds);
  return res;
}
