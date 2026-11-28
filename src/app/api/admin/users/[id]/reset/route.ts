import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { jsonError } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { issueTempPassword } from "@/lib/server/users";

export const runtime = "nodejs";

/** Admin sends a user a new temporary password (lost password, expired invite, failed SMS). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const admin = await requireUser({ admin: true });
  if (admin instanceof NextResponse) return admin;
  const { id } = await ctx.params;
  if (!db().prepare("SELECT id FROM users WHERE id = ?").get(id)) return jsonError("User not found.", 404);
  const delivery = await issueTempPassword(id, new URL(req.url).origin);
  return NextResponse.json(delivery);
}
