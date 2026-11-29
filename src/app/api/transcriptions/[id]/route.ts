import { NextResponse } from "next/server";
import { jsonError } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { deleteTranscription, getTranscription } from "@/lib/server/transcriptions";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const t = getTranscription(user, (await ctx.params).id);
  if (!t) return jsonError("Transcription not found.", 404);
  return NextResponse.json({ transcription: t });
}

/** Deletes one of the user's transcriptions (reports that already used it keep their own copy). */
export async function DELETE(_req: Request, ctx: Ctx) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  if (!deleteTranscription(user, (await ctx.params).id)) return jsonError("Transcription not found.", 404);
  return NextResponse.json({ ok: true });
}
