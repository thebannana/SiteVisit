"use client";

import { useEffect, useRef, useState } from "react";
import { KeyRound, Loader2, Lock, Phone, ShieldCheck, X } from "lucide-react";
import type { SignatureItem } from "@/types/checklist.types";
import { cn } from "@/lib/utils";
import { normalizePhone, postJson } from "./api";

type StartResponse = { requestId: string };
type VerifyResponse = { granted: boolean; signedAt: string | null };

export function SignatureLockModal({
  item,
  segmentName,
  onClose,
  onSigned,
}: {
  item: SignatureItem;
  segmentName: string;
  onClose: () => void;
  onSigned: (signerName: string) => void;
}) {
  const [phone, setPhone] = useState("");
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [requestId, setRequestId] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [countdown, setCountdown] = useState(0);

  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (countdown <= 0) return;
    const id = setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(id);
  }, [countdown]);

  const start = async () => {
    const normalized = normalizePhone(phone);
    if (!normalized) {
      return setError("Enter a valid phone number in international format, e.g. +49 151 2345678.");
    }
    setBusy(true);
    setError(null);
    const r = await postJson<StartResponse>("/api/integrations/2fa/start", { phone: normalized });
    setBusy(false);

    if (r.kind === "ok") {
      setRequestId(r.data.requestId);
      setDemo(r.data.requestId.startsWith("demo-"));
      setStep("code");
      setDigits(["", "", "", "", "", ""]);
      setCountdown(30);
      setTimeout(() => otpRefs.current[0]?.focus(), 60);
    } else if (r.kind === "unavailable") {
      setRequestId("demo-offline");
      setDemo(true);
      setStep("code");
      setDigits(["", "", "", "", "", ""]);
      setCountdown(30);
      setTimeout(() => otpRefs.current[0]?.focus(), 60);
    } else {
      setError(r.message);
    }
  };

  const verify = async (overrideCode?: string) => {
    const code = overrideCode ?? digits.join("");
    if (!/^\d{6}$/.test(code)) {
      setShake(true);
      setTimeout(() => setShake(false), 350);
      return setError("Enter the 6-digit verification code.");
    }
    const normalized = normalizePhone(phone) ?? phone;
    setBusy(true);
    setError(null);

    if (requestId === "demo-offline") {
      setBusy(false);
      return onSigned(normalized);
    }

    const r = await postJson<VerifyResponse>("/api/integrations/2fa/verify", { requestId, code });
    setBusy(false);
    if (r.kind === "ok" && r.data.granted) {
      onSigned(normalized);
    } else if (r.kind === "ok") {
      setShake(true);
      setTimeout(() => setShake(false), 350);
      setError("Code not accepted. Please try again.");
    } else if (r.kind === "unavailable") {
      setError("Verification service unreachable. Please retry.");
    } else {
      setError(r.message);
    }
  };

  const handleOtpChange = (idx: number, raw: string) => {
    const clean = raw.replace(/\D/g, "");
    if (!clean) {
      const next = [...digits];
      next[idx] = "";
      setDigits(next);
      return;
    }
    if (clean.length > 1) {
      const next = [...digits];
      for (let i = 0; i < 6 - idx && i < clean.length; i++) next[idx + i] = clean[i];
      setDigits(next);
      otpRefs.current[Math.min(5, idx + clean.length)]?.focus();
      if (next.every((d) => d.length === 1)) void verify(next.join(""));
      return;
    }
    const next = [...digits];
    next[idx] = clean;
    setDigits(next);
    if (idx < 5) otpRefs.current[idx + 1]?.focus();
    if (next.every((d) => d.length === 1)) void verify(next.join(""));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full rounded-t-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl sm:max-w-md sm:rounded-3xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--border-strong)] sm:hidden" />

        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-primary)]">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">Sign & lock with 2FA</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {item.title} · <span className="font-medium">{segmentName}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {step === "phone" ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void start();
            }}
            className="space-y-4"
          >
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              {item.signingPersonType === "Customer" ? "Customer" : "Consultant"} mobile number
              <div className="relative mt-1.5 flex items-center">
                <Phone className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--text-tertiary)]" />
                <input
                  autoFocus
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+49 151 2345678"
                  className="focus-mono h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] pl-10 pr-3 text-base text-[var(--text-primary)] sm:h-10 sm:text-sm"
                />
              </div>
            </label>
            <p className="text-xs text-[var(--text-secondary)]">
              A 6-digit one-time code is sent via Vonage Verify v2.
            </p>
            {error && (
              <p
                role="alert"
                className="rounded-xl px-3 py-2 text-xs font-medium"
                style={{ backgroundColor: "var(--status-danger-bg)", color: "var(--status-danger-fg)" }}
              >
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="focus-mono flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-bg)] text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-60 sm:h-10"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />} Send code
            </button>
          </form>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
            className="space-y-4"
          >
            {demo && (
              <p
                className="rounded-xl px-3 py-2 text-xs"
                style={{ backgroundColor: "var(--status-warning-bg)", color: "var(--status-warning-fg)" }}
              >
                Demo mode: enter 123456 (or any 6 digits if offline).
              </p>
            )}
            <p className="text-xs text-[var(--text-secondary)]">
              Code sent to <span className="font-medium text-[var(--text-primary)]">{normalizePhone(phone)}</span>
            </p>

            <div className={cn("flex items-center justify-between gap-2", shake && "animate-shake")}>
              {digits.map((d, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    otpRefs.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  autoComplete={idx === 0 ? "one-time-code" : "off"}
                  value={d}
                  onChange={(e) => handleOtpChange(idx, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Backspace" && !digits[idx] && idx > 0) otpRefs.current[idx - 1]?.focus();
                  }}
                  className="focus-mono h-12 min-w-0 flex-1 max-w-[48px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-center font-mono text-lg font-semibold text-[var(--text-primary)]"
                />
              ))}
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-xl px-3 py-2 text-xs font-medium"
                style={{ backgroundColor: "var(--status-danger-bg)", color: "var(--status-danger-fg)" }}
              >
                {error}
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setStep("phone");
                  setDigits(["", "", "", "", "", ""]);
                  setError(null);
                }}
                className="h-11 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-primary)] sm:h-10"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent-bg)] text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-60 sm:h-10"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                Verify & {item.locksSegment ? "lock" : "sign"}
              </button>
            </div>

            <div className="text-center text-xs text-[var(--text-secondary)]">
              {countdown > 0 ? (
                <span className="tabular-nums">Resend in {countdown}s</span>
              ) : (
                <button type="button" onClick={start} className="font-medium text-[var(--text-primary)] underline">
                  Resend code
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
