/**
 * src/app/api/integrations/2fa/start/route.ts
 *
 * POST /api/integrations/2fa/start
 *
 * Triggers a Vonage Verify v2 OTP to the consultant's phone number.
 * Uses JWT auth (VONAGE_APPLICATION_ID + VONAGE_PRIVATE_KEY / ./private.key).
 *
 * Request body (JSON):
 *   { "phone": "+49XXXXXXXXXX" }  — E.164 format, dynamically from UI
 *
 * Response:
 *   200: { "requestId": string }
 *   400: { "error": string }
 *   500: { "error": string }
 *
 * DEMO_FALLBACK: Returns a synthetic requestId when keys are absent.
 */

import { NextRequest, NextResponse } from "next/server";
import type { Channels } from "@vonage/verify2";
import { requireUser } from "@/lib/server/session";
import { z } from "zod";
import fs from "fs";
import path from "path";

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------
const StartSchema = z.object({
  phone: z
    .string()
    .min(7)
    .max(20)
    .regex(/^\+?[1-9]\d{6,18}$/, "Must be a valid E.164 phone number"),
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

/**
 * Resolves the private key PEM content:
 *   1. If VONAGE_PRIVATE_KEY is a file path (e.g. "./private.key"), read it.
 *   2. If it looks like a PEM block (starts with "-----"), normalise \n escapes.
 *   3. Otherwise treat as raw content.
 */
function resolvePrivateKey(): string {
  const raw = process.env.VONAGE_PRIVATE_KEY ?? "./private.key";

  // File path resolution
  if (!raw.startsWith("-----")) {
    const resolved = path.resolve(process.cwd(), raw);
    if (fs.existsSync(resolved)) {
      return fs.readFileSync(resolved, "utf8");
    }
  }

  // Inline PEM with literal \n sequences
  return raw.replace(/\\n/g, "\n");
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  const auth = await requireUser(); // signed-in users only
  if (auth instanceof NextResponse) return auth;

  // 1. Parse & validate body
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = StartSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 }
    );
  }

  const { phone } = parsed.data;

  // 2. DEMO_FALLBACK
  if (isDemoMode()) {
    const demoRequestId = `demo-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 9)}`;
    console.info(`[2FA/start] DEMO_FALLBACK — synthetic requestId: ${demoRequestId}`);
    return NextResponse.json({ requestId: demoRequestId });
  }

  // 3. Live Vonage Verify v2
  try {
    const privateKey = resolvePrivateKey();
    const appId = process.env.VONAGE_APPLICATION_ID!;
    const brand =
      process.env.VONAGE_VERIFY_BRAND?.slice(0, 16) ?? "Reonic Copilot";

    // Use umbrella SDK for stable sub-package compatibility
    const { Vonage } = await import("@vonage/server-sdk");

    const vonage = new Vonage({
      applicationId: appId,
      privateKey,
    });

    const response = await vonage.verify2.newRequest({
      brand,
      workflow: [
        {
          channel: "sms" as Channels.SMS,
          to: phone,
        },
      ],
      codeLength: 6,
    });

    return NextResponse.json({ requestId: response.requestId });
  } catch (err) {
    console.error("[2FA/start] Vonage Verify v2 error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to start verification",
      },
      { status: 500 }
    );
  }
}
