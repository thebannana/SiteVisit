/**
 * src/app/api/integrations/2fa/verify/route.ts
 *
 * POST /api/integrations/2fa/verify
 *
 * Checks the 6-digit OTP code against a Vonage Verify v2 requestId.
 *
 * Request body (JSON):
 *   { "requestId": string, "code": string }
 *
 * Response:
 *   200: { "granted": boolean, "signedAt": string (ISO-8601) }
 *   400: { "error": string }
 *   500: { "error": string }
 *
 * DEMO_FALLBACK: code "123456" is always accepted in demo mode.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/server/session";
import { z } from "zod";
import fs from "fs";
import path from "path";

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------
const VerifySchema = z.object({
  requestId: z.string().min(1, "requestId is required"),
  code: z
    .string()
    .length(6, "Code must be exactly 6 digits")
    .regex(/^\d{6}$/, "Code must be 6 numeric digits"),
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isDemoMode(): boolean {
  return (
    process.env.DEMO_FALLBACK === "true" ||
    !process.env.VONAGE_APPLICATION_ID ||
    !process.env.VONAGE_PRIVATE_KEY
  );
}

function resolvePrivateKey(): string {
  const raw = process.env.VONAGE_PRIVATE_KEY ?? "./private.key";
  if (!raw.startsWith("-----")) {
    const resolved = path.resolve(/*turbopackIgnore: true*/ process.cwd(), raw);
    if (fs.existsSync(resolved)) {
      return fs.readFileSync(resolved, "utf8");
    }
  }
  return raw.replace(/\\n/g, "\n");
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  const auth = await requireUser(); // signed-in users only
  if (auth instanceof NextResponse) return auth;

  // 1. Parse & validate
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = VerifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 }
    );
  }

  const { requestId, code } = parsed.data;

  // 2. DEMO_FALLBACK — accept code "123456"
  if (isDemoMode() || requestId.startsWith("demo-")) {
    const granted = code === "123456";
    console.info(
      `[2FA/verify] DEMO_FALLBACK — code=${code} granted=${granted}`
    );
    return NextResponse.json({
      granted,
      signedAt: granted ? new Date().toISOString() : null,
    });
  }

  // 3. Live Vonage Verify v2
  try {
    const privateKey = resolvePrivateKey();
    const appId = process.env.VONAGE_APPLICATION_ID!;

    const { Vonage } = await import("@vonage/server-sdk");

    const vonage = new Vonage({
      applicationId: appId,
      privateKey,
    });

    await vonage.verify2.checkCode(requestId, code);

    // If checkRequest did not throw, the code is valid
    return NextResponse.json({ granted: true, signedAt: new Date().toISOString() });
  } catch (err) {
    // Vonage throws a specific error when code is wrong (status 400/incorrect code)
    const message =
      err instanceof Error ? err.message : "Verification failed";
    const isWrongCode =
      message.toLowerCase().includes("incorrect") ||
      message.toLowerCase().includes("invalid") ||
      message.toLowerCase().includes("code");

    if (isWrongCode) {
      return NextResponse.json({ granted: false, signedAt: null });
    }

    console.error("[2FA/verify] Vonage Verify v2 error:", err);
    return NextResponse.json({ error: "Verification failed" }, { status: 500 });
  }
}
