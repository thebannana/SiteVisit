import { NextResponse } from "next/server";
import { jsonError } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { MAX_PHOTO_BYTES, accessibleReport, addReportPhotos, isImageFile, isJunkFile } from "@/lib/server/reports";

export const runtime = "nodejs";

/** Uploads extra photos to a draft. Returns their URLs so the UI can attach them to a slot. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const row = accessibleReport(user, (await ctx.params).id);
  if (!row) return jsonError("Report not found.", 404);
  if (row.status !== "draft") return jsonError("This report is closed.", 409);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError("Could not read the upload.", 400);
  }
  const files: File[] = [];
  for (const entry of form.getAll("photos")) {
    if (typeof entry === "string" || isJunkFile(entry.name)) continue;
    if (!isImageFile(entry)) return jsonError(`“${entry.name}” is not a supported image.`, 400);
    if (entry.size > MAX_PHOTO_BYTES) return jsonError(`“${entry.name}” is larger than 15 MB.`, 400);
    files.push(entry);
  }
  if (!files.length) return jsonError("No photos in the upload.", 400);
  try {
    const photos = await addReportPhotos(row, files);
    return NextResponse.json({ photos }, { status: 201 });
  } catch (err) {
    return jsonError(err instanceof Error ? err.message : "Upload failed.", 400);
  }
}
