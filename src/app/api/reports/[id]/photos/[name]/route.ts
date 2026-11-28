import fs from "node:fs/promises";
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { accessibleReport, photoPath } from "@/lib/server/reports";

export const runtime = "nodejs";

/** Serves a report photo to its owner (or an admin). Photos are never public files. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string; name: string }> }) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const { id, name } = await ctx.params;
  const row = accessibleReport(user, id);
  if (!row) return jsonError("Not found.", 404);
  const resolved = photoPath(id, decodeURIComponent(name));
  if (!resolved) return jsonError("Not found.", 404);
  try {
    const buf = await fs.readFile(resolved.file);
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": resolved.mime,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
      },
    });
  } catch {
    return jsonError("Not found.", 404);
  }
}
