/**
 * Server-side Vonage helpers for login 2FA, report signing and temporary-password SMS.
 *
 * Demo mode is ONLY enabled by DEMO_FALLBACK=true. Missing keys without demo mode are a
 * configuration error, never a silent bypass, because these calls guard logins.
 * In demo mode no SMS is sent and the code 123456 is accepted.
 */
import fs from "node:fs";
import path from "node:path";
import type { Channels } from "@vonage/verify2";

export const DEMO_CODE = "123456";
export const isDemoMode = () => process.env.DEMO_FALLBACK === "true";

export class ConfigError extends Error {}

/** VONAGE_PRIVATE_KEY is either the PEM itself (\n escapes allowed) or a path to the key file. */
function resolvePrivateKey(raw: string): string {
  const value = raw.trim().replace(/^["']|["']$/g, "");
  if (value.startsWith("-----")) return value.replace(/\\n/g, "\n");
  const resolved = path.resolve(/*turbopackIgnore: true*/ process.cwd(), value);
  if (!fs.existsSync(resolved)) throw new ConfigError(`VONAGE_PRIVATE_KEY points to a file that doesn't exist (${path.basename(value)}).`);
  return fs.readFileSync(resolved, "utf8");
}

async function verifyClient() {
  const applicationId = process.env.VONAGE_APPLICATION_ID;
  const privateKey = process.env.VONAGE_PRIVATE_KEY;
  if (!applicationId || !privateKey) throw new ConfigError("Vonage Verify is not configured (VONAGE_APPLICATION_ID / VONAGE_PRIVATE_KEY).");
  const { Vonage } = await import("@vonage/server-sdk");
  return new Vonage({ applicationId, privateKey: resolvePrivateKey(privateKey) });
}

function httpStatus(err: unknown): number | undefined {
  const res = (err as { response?: { status?: number } })?.response;
  return typeof res?.status === "number" ? res.status : undefined;
}

/** Sends a 6-digit code by SMS. Returns the Vonage request id ("demo-…" in demo mode). */
export async function startVerification(phone: string): Promise<string> {
  if (isDemoMode()) {
    console.info(`[verify] DEMO_FALLBACK: no SMS sent to ${maskPhone(phone)}; use code ${DEMO_CODE}.`);
    return `demo-${crypto.randomUUID()}`;
  }
  const vonage = await verifyClient();
  const brand = (process.env.VONAGE_VERIFY_BRAND || "SiteVisit").slice(0, 16);
  const res = await vonage.verify2.newRequest({
    brand,
    workflow: [{ channel: "sms" as Channels.SMS, to: phone.replace(/^\+/, "") }],
    codeLength: 6,
  });
  return res.requestId;
}

export type CheckOutcome = "ok" | "wrong" | "expired";

export async function checkVerification(requestId: string, code: string): Promise<CheckOutcome> {
  if (requestId.startsWith("demo-")) {
    if (!isDemoMode()) return "expired"; // a demo request can never pass once demo mode is off
    return code === DEMO_CODE ? "ok" : "wrong";
  }
  const vonage = await verifyClient();
  try {
    await vonage.verify2.checkCode(requestId, code);
    return "ok";
  } catch (err) {
    const status = httpStatus(err);
    if (status === 400) return "wrong";
    if (status === 404 || status === 409 || status === 410) return "expired";
    throw err;
  }
}

/** Best effort: frees the number for a new request (Vonage allows one active request per number). */
export async function cancelVerification(requestId: string | null | undefined) {
  if (!requestId || requestId.startsWith("demo-") || isDemoMode()) return;
  try {
    const vonage = await verifyClient();
    await vonage.verify2.cancel(requestId);
  } catch {
    /* already completed or expired */
  }
}

/** Plain SMS through the Vonage SMS API. Returns false in demo mode (nothing sent). */
export async function sendSms(to: string, text: string): Promise<boolean> {
  if (isDemoMode()) {
    console.info(`[sms] DEMO_FALLBACK: would send an SMS to ${maskPhone(to)}.`);
    return false;
  }
  const apiKey = process.env.VONAGE_API_KEY;
  const apiSecret = process.env.VONAGE_API_SECRET;
  const from = process.env.VONAGE_FROM_NUMBER;
  if (!apiKey || !apiSecret || !from) throw new ConfigError("Vonage SMS is not configured (VONAGE_API_KEY / SECRET / FROM_NUMBER).");
  const { Vonage } = await import("@vonage/server-sdk");
  const vonage = new Vonage({ apiKey, apiSecret });
  const res = await vonage.sms.send({ to: to.replace(/^\+/, ""), from, text });
  const first = res.messages?.[0] as unknown as { status?: string | number; "error-text"?: string } | undefined;
  if (!first || String(first.status) !== "0") throw new Error(`SMS not sent: ${first?.["error-text"] ?? "unknown error"}`);
  return true;
}

export const maskPhone = (phone: string) => `•••${phone.replace(/\D/g, "").slice(-3)}`;
