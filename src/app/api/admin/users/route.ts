import { NextResponse } from "next/server";
import { z } from "zod";
import { db, newId, now } from "@/lib/server/db";
import { jsonError, normalizePhone, readJson } from "@/lib/server/http";
import { generateTempPassword, hashPassword } from "@/lib/server/passwords";
import { requireUser } from "@/lib/server/session";
import { issueTempPassword, listUsers } from "@/lib/server/users";

export const runtime = "nodejs";

export async function GET() {
  const admin = await requireUser({ admin: true });
  if (admin instanceof NextResponse) return admin;
  return NextResponse.json({ users: listUsers() });
}

const name = z.string().trim().min(1, "First and last name are required.").max(80);
const Body = z.object({
  firstName: name,
  lastName: name,
  username: z
    .string()
    .trim()
    .min(3, "Username needs at least 3 characters.")
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, "Username may only contain letters, numbers, dot, dash and underscore."),
  email: z.email("Enter a valid email address.").max(200),
  phone: z.string().max(30),
  role: z.enum(["user", "admin"]).default("user"),
});

/** Admin creates a user; a temporary password is texted to the user's phone. */
export async function POST(req: Request) {
  const admin = await requireUser({ admin: true });
  if (admin instanceof NextResponse) return admin;
  const body = await readJson(req, Body);
  if (body instanceof NextResponse) return body;

  const phone = normalizePhone(body.phone);
  if (!phone) return jsonError("Enter the phone number in international format, e.g. +387 62 123 456.", 400);

  const clash = db().prepare("SELECT username, email FROM users WHERE username = ? OR email = ?").get(body.username, body.email);
  if (clash) {
    const which = String(clash.username).toLowerCase() === body.username.toLowerCase() ? "username" : "email";
    return jsonError(`That ${which} is already taken.`, 409);
  }

  const id = newId();
  db()
    .prepare(
      `INSERT INTO users (id, username, email, first_name, last_name, phone, role, password_hash, must_change_password, created_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    .run(id, body.username, body.email.toLowerCase(), body.firstName, body.lastName, phone, body.role, hashPassword(generateTempPassword()), now(), admin.id);

  const delivery = await issueTempPassword(id, new URL(req.url).origin);
  return NextResponse.json({ id, ...delivery }, { status: 201 });
}
