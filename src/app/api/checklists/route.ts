import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, readJson } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { listChecklists, saveChecklist } from "@/lib/server/checklists";
import { checklistSchema } from "@/lib/server/schemas";
import type { Checklist } from "@/types/checklist.types";

export const runtime = "nodejs";

export async function GET() {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  return NextResponse.json({ checklists: await listChecklists() });
}

const Body = z.object({ name: z.string().trim().min(1).max(200), checklist: z.unknown() });

/** Saves an imported checklist so the whole team can reuse it. */
export async function POST(req: Request) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const body = await readJson(req, Body);
  if (body instanceof NextResponse) return body;
  const parsed = checklistSchema.safeParse(body.checklist);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return jsonError(`Not a valid Reonic checklist${issue ? ` (${issue.path.join(".")}: ${issue.message})` : ""}.`, 400);
  }
  const id = saveChecklist(body.name, parsed.data as unknown as Checklist, user.id);
  return NextResponse.json({ id }, { status: 201 });
}
