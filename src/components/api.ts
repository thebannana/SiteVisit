/**
 * Thin client for the backend routes owned by Person 2 / Person 3.
 * Every call distinguishes "route not available yet / offline" (→ UI uses a labelled demo fallback)
 * from a real error response (→ UI shows the error).
 */

export type ApiOutcome<T> =
  | { kind: "ok"; data: T }
  | { kind: "unavailable"; reason: string }
  | { kind: "error"; message: string };

export async function callApi<T>(url: string, init?: RequestInit): Promise<ApiOutcome<T>> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    return { kind: "unavailable", reason: e instanceof Error ? e.message : "network error" };
  }
  if (res.status === 404 || res.status === 501) return { kind: "unavailable", reason: `HTTP ${res.status}` };
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    if (res.ok) return { kind: "unavailable", reason: "non-JSON response" };
  }
  if (!res.ok) {
    const msg =
      body && typeof body === "object" && "error" in body ? String((body as { error: unknown }).error) : `HTTP ${res.status}`;
    return { kind: "error", message: msg };
  }
  return { kind: "ok", data: body as T };
}

export const postJson = <T,>(url: string, payload: unknown) =>
  callApi<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });

/** Loose E.164 check: optional +, 7–15 digits, spaces/dashes ignored. */
export function normalizePhone(input: string): string | null {
  const cleaned = input.replace(/[\s\-()]/g, "");
  return /^\+?[1-9]\d{6,14}$/.test(cleaned) ? (cleaned.startsWith("+") ? cleaned : `+${cleaned}`) : null;
}
