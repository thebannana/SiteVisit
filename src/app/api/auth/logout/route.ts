import { NextResponse } from "next/server";
import { clearSessionCookie, currentSession, deleteSession } from "@/lib/server/session";

export const runtime = "nodejs";

export async function POST() {
  const current = await currentSession();
  if (current) deleteSession(current.session.tokenHash);
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
