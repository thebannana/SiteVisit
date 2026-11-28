/**
 * src/app/api/integrations/sms/route.ts
 *
 * POST /api/integrations/sms
 *
 * Sends a homeowner follow-up SMS for missing checklist items using
 * Vonage SMS API (key/secret auth — separate from Verify v2 JWT auth).
 *
 * Request body (JSON):
 *   {
 *     "phone": string,          // Homeowner phone in E.164 format (e.g. "+49176...")
 *     "missingItems": string[], // List of missing checklist field labels
 *     "visitId"?: string        // Optional visit/run ID for tracking
 *   }
 *
 * Response:
 *   200: { "sent": boolean, "messageId": string }
 *   400: { "error": string }
 *   500: { "error": string }
 *
 * DEMO_FALLBACK: Logs the message and returns a synthetic messageId.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/server/session";
import { z } from "zod";

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------
const SmsSchema = z.object({
  phone: z
    .string()
    .min(7)
    .max(20)
    .regex(/^\+?[1-9]\d{6,18}$/, "Must be a valid E.164 phone number"),
  missingItems: z
    .array(z.string().min(1).max(200))
    .min(1, "At least one missing item is required")
    .max(20, "Cannot list more than 20 items in one SMS"),
  visitId: z.string().optional(),
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isDemoMode(): boolean {
  return (
    process.env.DEMO_FALLBACK === "true" ||
    !process.env.VONAGE_API_KEY ||
    !process.env.VONAGE_API_SECRET ||
    !process.env.VONAGE_FROM_NUMBER
  );
}

/** Build the SMS body from missing item labels */
function buildSmsBody(missingItems: string[], visitId?: string): string {
  const header = "Hallo! Für Ihren Solar-Besuch fehlen noch folgende Angaben:";
  const list = missingItems
    .slice(0, 10) // hard-cap to keep SMS < 1 segment where possible
    .map((item, i) => `${i + 1}. ${item}`)
    .join("\n");
  const footer =
    missingItems.length > 10
      ? `\n...und ${missingItems.length - 10} weitere.`
      : "";
  const ref = visitId ? `\nRef: ${visitId}` : "";
  return `${header}\n${list}${footer}${ref}\n\nVielen Dank, Ihr Reonic-Team`;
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

  const parsed = SmsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 }
    );
  }

  const { phone, missingItems, visitId } = parsed.data;
  const smsBody = buildSmsBody(missingItems, visitId);

  // 2. DEMO_FALLBACK
  if (isDemoMode()) {
    const demoMessageId = `demo-sms-${Date.now()}`;
    console.info(
      `[SMS] DEMO_FALLBACK — Would send to ${phone}:\n${smsBody}\nmessageId: ${demoMessageId}`
    );
    return NextResponse.json({ sent: true, messageId: demoMessageId });
  }

  // 3. Live Vonage SMS
  try {
    const { Vonage } = await import("@vonage/server-sdk");

    const vonage = new Vonage({
      apiKey: process.env.VONAGE_API_KEY!,
      apiSecret: process.env.VONAGE_API_SECRET!,
    });

    const response = await vonage.sms.send({
      to: phone,
      from: process.env.VONAGE_FROM_NUMBER!,
      text: smsBody,
    });

    const firstMsg = response.messages?.[0];
    if (!firstMsg) {
      throw new Error("No message in Vonage SMS response");
    }

    // Vonage SMS API returns status "0" (string) for success
    const statusStr = String(firstMsg.status);
    if (statusStr !== "0") {
      throw new Error(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        `Vonage SMS error: ${(firstMsg as any)["error-text"] ?? statusStr}`
      );
    }

    return NextResponse.json({
      sent: true,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      messageId: (firstMsg as any)["message-id"] ?? firstMsg.messageId ?? "unknown",
    });
  } catch (err) {
    console.error("[SMS] Vonage SMS error:", err);
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to send SMS",
      },
      { status: 500 }
    );
  }
}
