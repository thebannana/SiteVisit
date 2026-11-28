"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Moon,
  Phone,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { normalizePhone, postJson } from "./api";
import { useI18n } from "./i18n";
import { useTheme } from "./theme";

export interface AuthSession {
  email: string;
  name: string;
  phone: string;
  authenticatedAt: string;
}

interface Props {
  onAuthenticated: (session: AuthSession) => void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function maskPhone(phone: string): string {
  if (phone.length <= 6) return phone;
  return `${phone.slice(0, 3)} ••• ••• ${phone.slice(-3)}`;
}

export function AuthLoginView({ onAuthenticated }: Props) {
  const { t, locale, setLocale } = useI18n();
  const { resolved, toggle: toggleTheme } = useTheme();

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [step, setStep] = useState<"credentials" | "otp">("credentials");

  const [email, setEmail] = useState("consultant@reonic.de");
  const [password, setPassword] = useState("reonic2026");
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState("+49 151 2345678");

  const [requestId, setRequestId] = useState<string | null>(null);
  const [isDemoOtp, setIsDemoOtp] = useState(false);
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [countdown, setCountdown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(false);

  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const emailValid = EMAIL_RE.test(email.trim());

  useEffect(() => {
    if (countdown <= 0) return;
    const id = setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(id);
  }, [countdown]);

  const triggerShake = () => {
    setShake(true);
    setTimeout(() => setShake(false), 360);
  };

  const start2fa = async () => {
    setError(null);
    if (!emailValid) return setError(t("invalidEmail"));
    if (password.length < 6) return setError(t("invalidPassword"));
    const normalized = normalizePhone(phone);
    if (!normalized) return setError(t("invalidPhone"));

    setBusy(true);
    // TODO: Wire email/password sign-in or sign-up to a real auth endpoint before 2FA.
    const r = await postJson<{ requestId: string }>("/api/integrations/2fa/start", { phone: normalized });
    setBusy(false);

    if (r.kind === "ok") {
      setRequestId(r.data.requestId);
      setIsDemoOtp(r.data.requestId.startsWith("demo-"));
      setStep("otp");
      setDigits(["", "", "", "", "", ""]);
      setCountdown(30);
      setTimeout(() => otpRefs.current[0]?.focus(), 60);
    } else if (r.kind === "unavailable") {
      setRequestId("demo-offline");
      setIsDemoOtp(true);
      setStep("otp");
      setDigits(["", "", "", "", "", ""]);
      setCountdown(30);
      setTimeout(() => otpRefs.current[0]?.focus(), 60);
    } else {
      setError(r.message);
    }
  };

  const submitOtp = async (codeOverride?: string) => {
    const code = codeOverride ?? digits.join("");
    if (!/^\d{6}$/.test(code)) {
      triggerShake();
      return setError(t("invalidOtp"));
    }
    const normalized = normalizePhone(phone) ?? phone;
    setBusy(true);
    setError(null);

    if (requestId === "demo-offline") {
      setBusy(false);
      onAuthenticated({
        email: email.trim(),
        name: email.split("@")[0] || "Consultant",
        phone: normalized,
        authenticatedAt: new Date().toISOString(),
      });
      return;
    }

    const r = await postJson<{ granted: boolean; signedAt: string | null }>("/api/integrations/2fa/verify", {
      requestId: requestId ?? "",
      code,
    });
    setBusy(false);

    if (r.kind === "ok" && r.data.granted) {
      onAuthenticated({
        email: email.trim(),
        name: email.split("@")[0] || "Consultant",
        phone: normalized,
        authenticatedAt: r.data.signedAt ?? new Date().toISOString(),
      });
    } else if (r.kind === "ok") {
      triggerShake();
      setError(t("invalidOtp"));
    } else if (r.kind === "unavailable") {
      triggerShake();
      setError(t("otpNetworkError"));
    } else {
      triggerShake();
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
    // Handle paste or multi-char autofill
    if (clean.length > 1) {
      const next = [...digits];
      for (let i = 0; i < 6 - idx && i < clean.length; i++) {
        next[idx + i] = clean[i];
      }
      setDigits(next);
      const focusIdx = Math.min(5, idx + clean.length);
      otpRefs.current[focusIdx]?.focus();
      if (next.every((d) => d.length === 1)) {
        submitOtp(next.join(""));
      }
      return;
    }
    const next = [...digits];
    next[idx] = clean;
    setDigits(next);
    if (idx < 5) {
      otpRefs.current[idx + 1]?.focus();
    }
    if (next.every((d) => d.length === 1)) {
      submitOtp(next.join(""));
    }
  };

  const handleOtpKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[idx] && idx > 0) {
      otpRefs.current[idx - 1]?.focus();
    } else if (e.key === "ArrowLeft" && idx > 0) {
      otpRefs.current[idx - 1]?.focus();
    } else if (e.key === "ArrowRight" && idx < 5) {
      otpRefs.current[idx + 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = Array.from({ length: 6 }, (_, i) => pasted[i] ?? "");
    setDigits(next);
    otpRefs.current[Math.min(5, pasted.length)]?.focus();
    if (next.every((d) => d.length === 1)) {
      submitOtp(next.join(""));
    }
  };

  return (
    <div className="grid min-h-screen bg-[var(--bg-canvas)] lg:grid-cols-2">
      {/* Left: Form Panel */}
      <div className="flex flex-col justify-between bg-[var(--bg-surface)] px-5 py-6 sm:px-10 lg:px-14">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)]">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <p className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">{t("brand")}</p>
              <p className="text-[11px] text-[var(--text-secondary)]">{t("brandSub")}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-full bg-[var(--bg-track)] p-0.5 text-xs">
              {(["en", "de"] as const).map((loc) => (
                <button
                  key={loc}
                  type="button"
                  onClick={() => setLocale(loc)}
                  className={cn(
                    "rounded-full px-2.5 py-1 font-medium uppercase transition-all",
                    locale === loc
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {loc}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="focus-mono flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              {resolved === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div className="mx-auto my-10 w-full max-w-sm">
          {step === "credentials" ? (
            <div className="space-y-6 transition-all duration-200">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-[28px]">
                  {mode === "signin" ? t("welcomeBack") : t("createAccount")}
                </h1>
                <p className="mt-1.5 text-sm text-[var(--text-secondary)]">{t("authSubtitle")}</p>
              </div>

              {/* iOS Segmented Control */}
              <div className="grid grid-cols-2 rounded-xl bg-[var(--bg-track)] p-1 text-sm">
                {(["signin", "signup"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setMode(m);
                      setError(null);
                    }}
                    className={cn(
                      "h-9 rounded-[10px] font-medium transition-all duration-150",
                      mode === m
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                    )}
                  >
                    {m === "signin" ? t("signIn") : t("signUp")}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  start2fa();
                }}
                className="space-y-4"
              >
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">{t("emailLabel")}</span>
                  <div className="relative flex items-center">
                    <Mail className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--text-tertiary)]" />
                    <input
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={t("emailPlaceholder")}
                      className="focus-mono h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] pl-10 pr-10 text-base text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] sm:h-10 sm:text-sm"
                    />
                    {emailValid && (
                      <span
                        className="absolute right-3 flex h-5 w-5 items-center justify-center rounded-full"
                        style={{ backgroundColor: "var(--status-success-bg)", color: "var(--status-success-fg)" }}
                      >
                        <Check className="h-3 w-3" strokeWidth={2.5} />
                      </span>
                    )}
                  </div>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">{t("passwordLabel")}</span>
                  <div className="relative flex items-center">
                    <Lock className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--text-tertiary)]" />
                    <input
                      type={showPassword ? "text" : "password"}
                      autoComplete={mode === "signin" ? "current-password" : "new-password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t("passwordPlaceholder")}
                      className="focus-mono h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] pl-10 pr-11 text-base text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] sm:h-10 sm:text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2 flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">{t("phoneLabel")}</span>
                  <div className="relative flex items-center">
                    <Phone className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--text-tertiary)]" />
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder={t("phonePlaceholder")}
                      className="focus-mono h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] pl-10 pr-3.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] sm:h-10 sm:text-sm"
                    />
                  </div>
                </label>

                {error && (
                  <p
                    role="alert"
                    aria-live="polite"
                    className="rounded-xl px-3 py-2 text-xs font-medium"
                    style={{ backgroundColor: "var(--status-danger-bg)", color: "var(--status-danger-fg)" }}
                  >
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="focus-mono flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-bg)] text-sm font-medium text-[var(--accent-fg)] transition-all hover:bg-[var(--accent-hover)] active:scale-[0.98] disabled:opacity-60 sm:h-10"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  {busy ? t("sendingCode") : t("continueBtn")}
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-6 transition-all duration-200">
              <button
                type="button"
                onClick={() => {
                  setStep("credentials");
                  setError(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> {t("backToLogin")}
              </button>

              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-[28px]">
                  {t("verifyTitle")}
                </h1>
                <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                  {t("verifySubtitle")}{" "}
                  <span className="font-medium text-[var(--text-primary)]">{maskPhone(normalizePhone(phone) ?? phone)}</span>
                </p>
              </div>

              {isDemoOtp && (
                <p
                  className="rounded-xl px-3 py-2 text-xs"
                  style={{ backgroundColor: "var(--status-warning-bg)", color: "var(--status-warning-fg)" }}
                >
                  {t("demoOtpHint")}
                </p>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitOtp();
                }}
                className="space-y-5"
              >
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
                      aria-label={`Digit ${idx + 1}`}
                      value={d}
                      onChange={(e) => handleOtpChange(idx, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                      onPaste={handleOtpPaste}
                      className="focus-mono h-12 min-w-0 flex-1 max-w-[52px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-center font-mono text-lg font-semibold tabular-nums text-[var(--text-primary)] transition-all"
                    />
                  ))}
                </div>

                {error && (
                  <p
                    role="alert"
                    aria-live="polite"
                    className="rounded-xl px-3 py-2 text-xs font-medium"
                    style={{ backgroundColor: "var(--status-danger-bg)", color: "var(--status-danger-fg)" }}
                  >
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="focus-mono flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-bg)] text-sm font-medium text-[var(--accent-fg)] transition-all hover:bg-[var(--accent-hover)] active:scale-[0.98] disabled:opacity-60 sm:h-10"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  {busy ? t("verifying") : t("verifyBtn")}
                </button>

                <div className="text-center text-xs text-[var(--text-secondary)]">
                  {countdown > 0 ? (
                    <span className="tabular-nums">
                      {t("resendIn")} {countdown}s
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={start2fa}
                      className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-80"
                    >
                      {t("resendCode")}
                    </button>
                  )}
                </div>
              </form>
            </div>
          )}
        </div>

        <p className="text-center text-xs text-[var(--text-tertiary)] lg:text-left">{t("legalNote")}</p>
      </div>

      {/* Right: Monochrome Illustration Panel (hidden below lg) */}
      <div className="relative hidden overflow-hidden border-l border-[var(--border-subtle)] bg-gradient-to-br from-[#F4F4F5] to-[#E4E4E7] dark:from-[#141417] dark:to-[#09090B] lg:flex lg:items-center lg:justify-center lg:p-12">
        <div
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, var(--border-strong) 1px, transparent 0)",
            backgroundSize: "24px 24px",
          }}
        />
        <div className="relative z-10 w-full max-w-sm space-y-6">
          <div className="rounded-3xl border border-[var(--border-subtle)] bg-[#09090B] p-7 text-white shadow-2xl dark:bg-[#1C1C20]">
            <div className="mb-6 flex items-center justify-between">
              <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium text-zinc-200">
                Vonage Verify v2
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#09090B]">
                <Check className="h-4 w-4" strokeWidth={2.5} />
              </span>
            </div>
            <div className="space-y-3">
              <div className="h-2.5 w-2/3 rounded-full bg-white/20" />
              <div className="h-2.5 w-1/2 rounded-full bg-white/10" />
            </div>
            <div className="mt-8 grid grid-cols-3 gap-2">
              {[1, 2, 3].map((n) => (
                <div key={n} className="rounded-xl border border-white/10 bg-white/5 p-3">
                  <div className="h-2 w-8 rounded-full bg-white/25" />
                  <div className="mt-2 h-4 w-10 rounded bg-white/15" />
                </div>
              ))}
            </div>
          </div>
          <div className="px-2">
            <p className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">{t("heroIllusTitle")}</p>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">{t("heroIllusSub")}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
