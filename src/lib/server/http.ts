import { NextResponse } from "next/server";
import type { z } from "zod";

export const jsonError = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/** Parses and validates a JSON body. Returns the data, or a 400 response to return directly. */
export async function readJson<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S> | NextResponse> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON body.", 400);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "Invalid request.", 400);
  return parsed.data;
}

/** E.164: optional +, 7–15 digits. Returns "+<digits>" or null. */
export function normalizePhone(input: string): string | null {
  const cleaned = input.replace(/[\s\-()./]/g, "");
  if (!/^\+?[1-9]\d{6,14}$/.test(cleaned)) return null;
  return cleaned.startsWith("+") ? cleaned : `+${cleaned}`;
}
