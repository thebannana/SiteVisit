/**
 * Cookie sessions. The browser only holds a random token (httpOnly cookie); the database stores
 * its SHA-256 hash, so a leaked database cannot be replayed as a cookie.
 *
 * Stages: "otp" (password ok, waiting for SMS code) -> "set_password" (first login with a
 * temporary password) -> "active" (full access).
 */
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { db, now } from "./db";

export const SESSION_COOKIE = "sv_session";
export const PENDING_TTL_MS = 10 * 60 * 1000;
export const ACTIVE_TTL_MS = 12 * 60 * 60 * 1000;

export type Role = "admin" | "user";
export type SessionStage = "otp" | "set_password" | "active";

export type AppUser = {
  id: string;
  username: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  role: Role;
  mustChangePassword: boolean;
};

export type SessionRow = {
  tokenHash: string;
  userId: string;
  stage: SessionStage;
  verifyRequestId: string | null;
  otpAttempts: number;
  expiresAt: number;
};

const sha256 = (v: string) => crypto.createHash("sha256").update(v).digest("hex");

export function toAppUser(row: Record<string, unknown>): AppUser {
  return {
    id: String(row.id),
    username: String(row.username),
    email: String(row.email),
    firstName: String(row.first_name),
    lastName: String(row.last_name),
    phone: String(row.phone),
    role: row.role === "admin" ? "admin" : "user",
    mustChangePassword: Number(row.must_change_password) === 1,
  };
}

export function createSession(userId: string, stage: SessionStage, verifyRequestId: string | null) {
  const token = crypto.randomBytes(32).toString("base64url");
  const ttl = stage === "active" ? ACTIVE_TTL_MS : PENDING_TTL_MS;
  db()
    .prepare("INSERT INTO sessions (token_hash, user_id, stage, verify_request_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(sha256(token), userId, stage, verifyRequestId, now(), now() + ttl);
  return { token, maxAgeSeconds: Math.floor(ttl / 1000) };
}

export function lookupSession(token: string | undefined): { session: SessionRow; user: AppUser } | null {
  if (!token || token.length > 200) return null;
  const row = db()
    .prepare(
      `SELECT s.token_hash, s.user_id, s.stage, s.verify_request_id, s.otp_attempts, s.expires_at, u.*
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
    )
    .get(sha256(token));
  if (!row) return null;
  if (Number(row.expires_at) < now()) {
    db().prepare("DELETE FROM sessions WHERE token_hash = ?").run(String(row.token_hash));
    return null;
  }
  return {
    session: {
      tokenHash: String(row.token_hash),
      userId: String(row.user_id),
      stage: row.stage as SessionStage,
      verifyRequestId: row.verify_request_id ? String(row.verify_request_id) : null,
      otpAttempts: Number(row.otp_attempts),
      expiresAt: Number(row.expires_at),
    },
    user: toAppUser(row),
  };
}

/** Moves a session to a new stage and gives it a fresh expiry for that stage. */
export function advanceSession(tokenHash: string, stage: SessionStage) {
  const ttl = stage === "active" ? ACTIVE_TTL_MS : PENDING_TTL_MS;
  db()
    .prepare("UPDATE sessions SET stage = ?, verify_request_id = NULL, otp_attempts = 0, expires_at = ? WHERE token_hash = ?")
    .run(stage, now() + ttl, tokenHash);
  return Math.floor(ttl / 1000);
}

export function deleteSession(tokenHash: string) {
  db().prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
}

export function deleteSessionsForUser(userId: string) {
  db().prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
}

export function setSessionCookie(res: NextResponse, token: string, maxAgeSeconds: number) {
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
}

/** Current session from the request cookie (server components and route handlers). */
export async function currentSession() {
  const store = await cookies();
  return lookupSession(store.get(SESSION_COOKIE)?.value);
}

/** Fully logged-in user, or null. */
export async function currentUser(): Promise<AppUser | null> {
  const s = await currentSession();
  return s && s.session.stage === "active" ? s.user : null;
}

/** For route handlers: returns the user, or a 401/403 JSON response to return directly. */
export async function requireUser(opts: { admin?: boolean } = {}): Promise<AppUser | NextResponse> {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (opts.admin && user.role !== "admin") return NextResponse.json({ error: "Admins only." }, { status: 403 });
  return user;
}
