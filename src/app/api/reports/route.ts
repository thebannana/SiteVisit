import { NextResponse } from "next/server";
import { jsonError } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { getChecklist } from "@/lib/server/checklists";
import { MAX_PHOTOS, MAX_PHOTO_BYTES, createReport, isImageFile, isJunkFile, listReports } from "@/lib/server/reports";
import { transcriptSchema, voiceNotesSchema } from "@/lib/server/schemas";
import type { Transcript, VoiceNote } from "@/lib/reportTypes";

export const runtime = "nodejs";

export async function GET() {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  return NextResponse.json({ reports: listReports(user) });
}

function jsonField(form: FormData, key: string): unknown {
  const v = form.get(key);
  if (typeof v !== "string" || !v) return undefined;
  return JSON.parse(v);
}

/**
 * Creates a draft report from the "New site visit" stepper (multipart form):
 * title, checklistId, transcript? (JSON), voiceNotes? (JSON), photos (files).
 * Generation runs separately via POST /api/reports/:id/generate.
 */
export async function POST(req: Request) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError("Could not read the upload.", 400);
  }

  const title = String(form.get("title") ?? "").trim().slice(0, 200);
  if (!title) return jsonError("Give the report a name.", 400);

  const checklist = await getChecklist(String(form.get("checklistId") ?? ""));
  if (!checklist) return jsonError("Pick a checklist.", 400);

  let transcript: Transcript | null = null;
  let voiceNotes: VoiceNote[] = [];
  try {
    const t = jsonField(form, "transcript");
    if (t !== undefined) {
      const parsed = transcriptSchema.safeParse(t);
      if (!parsed.success) return jsonError("The transcript must have segments with timeSeconds, speaker and text.", 400);
      transcript = parsed.data;
    }
    const v = jsonField(form, "voiceNotes");
    if (v !== undefined) {
      const parsed = voiceNotesSchema.safeParse(v);
      if (!parsed.success) return jsonError("Invalid voice notes.", 400);
      voiceNotes = parsed.data;
    }
  } catch {
    return jsonError("Transcript or voice notes are not valid JSON.", 400);
  }

  const photos: File[] = [];
  for (const entry of form.getAll("photos")) {
    if (typeof entry === "string" || isJunkFile(entry.name)) continue;
    if (!isImageFile(entry)) return jsonError(`“${entry.name}” is not a supported image (JPG, PNG, WEBP, HEIC).`, 400);
    if (entry.size > MAX_PHOTO_BYTES) return jsonError(`“${entry.name}” is larger than 15 MB.`, 400);
    photos.push(entry);
  }
  if (photos.length > MAX_PHOTOS) return jsonError(`At most ${MAX_PHOTOS} photos per report.`, 400);
  if (!transcript?.segments.length && !voiceNotes.length && !photos.length) {
    return jsonError("Add a transcript, a recording or photos first.", 400);
  }

  const id = await createReport(user, { title, checklist, transcript, voiceNotes, photos });
  return NextResponse.json({ id }, { status: 201 });
}
