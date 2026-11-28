import { db, now } from "./db";
import { generateTempPassword, hashPassword } from "./passwords";
import { deleteSessionsForUser } from "./session";
import { isDemoMode, maskPhone, sendSms } from "./vonage";

export const TEMP_PASSWORD_TTL_MS = 24 * 60 * 60 * 1000;

export type UserListEntry = {
  id: string;
  username: string;
  email: string;
  firstName: string;
  lastName: string;
  phoneHint: string;
  role: "admin" | "user";
  pendingFirstLogin: boolean;
  createdAt: number;
};

export function listUsers(): UserListEntry[] {
  return db()
    .prepare("SELECT * FROM users ORDER BY created_at DESC")
    .all()
    .map((u) => ({
      id: String(u.id),
      username: String(u.username),
      email: String(u.email),
      firstName: String(u.first_name),
      lastName: String(u.last_name),
      phoneHint: maskPhone(String(u.phone)),
      role: u.role === "admin" ? "admin" : "user",
      pendingFirstLogin: Number(u.must_change_password) === 1,
      createdAt: Number(u.created_at),
    }));
}

export type TempPasswordDelivery = { smsSent: boolean; smsError?: string; demoTempPassword?: string };

/**
 * Sets a fresh temporary password (valid 24 h, must be changed on first login), signs the user
 * out everywhere and texts the password to their phone. Only in DEMO_FALLBACK mode, where no SMS
 * is sent, is the password returned so the admin can pass it on for testing.
 */
export async function issueTempPassword(userId: string, origin: string): Promise<TempPasswordDelivery> {
  const user = db().prepare("SELECT username, first_name, phone FROM users WHERE id = ?").get(userId);
  if (!user) throw new Error("User not found.");
  const temp = generateTempPassword();
  db()
    .prepare("UPDATE users SET password_hash = ?, must_change_password = 1, temp_password_expires_at = ?, failed_logins = 0, locked_until = NULL WHERE id = ?")
    .run(hashPassword(temp), now() + TEMP_PASSWORD_TTL_MS, userId);
  deleteSessionsForUser(userId);

  const base = (process.env.APP_URL || origin).replace(/\/+$/, "");
  const text =
    `Hi ${String(user.first_name)}, your Site Visit Copilot account is ready.\n` +
    `Username: ${String(user.username)}\nTemporary password: ${temp}\n` +
    `It is valid for 24 hours. Sign in at ${base}/login and choose your own password.`;
  try {
    const sent = await sendSms(String(user.phone), text);
    if (!sent && isDemoMode()) return { smsSent: false, demoTempPassword: temp };
    return { smsSent: sent };
  } catch (err) {
    console.error("[users] temp password SMS failed:", err);
    return { smsSent: false, smsError: err instanceof Error ? err.message : "SMS failed" };
  }
}
