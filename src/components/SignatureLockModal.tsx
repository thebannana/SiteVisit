"use client";

import { useState } from "react";
import { KeyRound, Loader2, Lock, Phone, ShieldCheck, X } from "lucide-react";
import type { SignatureItem } from "@/types/checklist.types";
import { normalizePhone, postJson } from "./api";

type StartResponse = { requestId: string };
type VerifyResponse = { verified: boolean; error?: string };

export function SignatureLockModal({
  item,
  segmentName,
  onClose,
  onSigned,
}: {
  item: SignatureItem;
  segmentName: string;
  onClose: () => void;
  onSigned: (phone: string) => void;
}) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [requestId, setRequestId] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    const normalized = normalizePhone(phone);
    if (!normalized) return setError("Enter a valid phone number in international format, e.g. +49 151 2345678.");
    setBusy(true);
    setError(null);
    const r = await postJson<StartResponse>("/api/integrations/2fa/start", { phoneNumber: normalized });
    setBusy(false);
    if (r.kind === "ok") {
      setRequestId(r.data.requestId);
      setDemo(false);
      setStep("code");
    } else if (r.kind === "unavailable") {
      setRequestId("demo");
      setDemo(true);
      setStep("code");
    } else setError(r.message);
  };

  const verify = async () => {
    if (!/^\d{4,6}$/.test(code)) return setError("The code has 4–6 digits.");
    const normalized = normalizePhone(phone)!;
    setBusy(true);
    setError(null);
    if (demo) {
      setBusy(false);
      return onSigned(normalized);
    }
    const r = await postJson<VerifyResponse>("/api/integrations/2fa/verify", { requestId, code });
    setBusy(false);
    if (r.kind === "ok" && r.data.verified) onSigned(normalized);
    else if (r.kind === "ok") setError(r.data.error ?? "Code not accepted. Please try again.");
    else if (r.kind === "unavailable") setError("Verification service unreachable. Please retry.");
    else setError(r.message);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div className="mb-4 flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-violet-100 p-2.5">
              <ShieldCheck className="h-5 w-5 text-violet-700" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Sign & lock with 2FA</h2>
              <p className="text-xs text-slate-500">
                {item.title} · <span className="font-medium">{segmentName}</span>
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        {step === "phone" ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              start();
            }}
            className="space-y-3"
          >
            <label className="block text-xs font-medium text-slate-700">
              {item.signingPersonType === "Customer" ? "Customer" : "Consultant"} mobile number
              <div className="mt-1 flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 focus-within:border-violet-500">
                <Phone className="h-4 w-4 text-slate-400" />
                <input
                  autoFocus
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+49 151 2345678"
                  className="w-full text-sm outline-none"
                />
              </div>
            </label>
            <p className="text-xs text-slate-500">A one-time code is sent via Vonage Verify. The number is only used for this request.</p>
            {error && <p className="text-xs text-rose-600">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 py-2 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />} Send code
            </button>
          </form>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              verify();
            }}
            className="space-y-3"
          >
            {demo && (
              <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Demo fallback: the 2FA route isn’t available yet, so no SMS was sent. Enter any 4–6 digit code.
              </p>
            )}
            <label className="block text-xs font-medium text-slate-700">
              Code sent to {normalizePhone(phone)}
              <input
                autoFocus
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                placeholder="••••"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-lg tracking-[0.5em] outline-none focus:border-violet-500"
              />
            </label>
            {error && <p className="text-xs text-rose-600">{error}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setStep("phone");
                  setCode("");
                  setError(null);
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-violet-600 py-2 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                Verify & {item.locksSegment ? "lock segment" : "sign"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
