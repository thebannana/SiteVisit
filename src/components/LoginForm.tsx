"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, KeyRound, Loader2, Lock, MessageSquareText, ShieldCheck, Sun, User } from "lucide-react";
import { postJson } from "./api";
import { LocaleToggle, useI18n } from "./i18n";
import { ThemeToggle } from "./theme";

type Step = "credentials" | "otp" | "set_password";

export function LoginForm() {
  const router = useRouter();
  const { t } = useI18n();
  const [step, setStep] = useState<Step>("credentials");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [phoneHint, setPhoneHint] = useState("");
  const [demo, setDemo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const finish = () => {
    router.replace("/");
    router.refresh();
  };

  const backToStart = (message: string) => {
    setStep("credentials");
    setPassword("");
    setCode("");
    setError(message);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (step === "credentials") {
        const r = await postJson<{ phoneHint: string; demo: boolean }>("/api/auth/login", { username, password });
        if (r.kind !== "ok") return setError(r.kind === "error" ? r.message : t("common.serverUnreachable"));
        setPhoneHint(r.data.phoneHint);
        setDemo(r.data.demo);
        setStep("otp");
      } else if (step === "otp") {
        const r = await postJson<{ next: "done" | "set_password" }>("/api/auth/verify", { code });
        if (r.kind !== "ok") {
          const msg = r.kind === "error" ? r.message : t("common.serverUnreachable");
          return /sign in again/i.test(msg) ? backToStart(msg) : setError(msg);
        }
        if (r.data.next === "set_password") setStep("set_password");
        else finish();
      } else {
        const r = await postJson<{ next: "done" }>("/api/auth/set-password", { password: newPassword, confirm });
        if (r.kind !== "ok") {
          const msg = r.kind === "error" ? r.message : t("common.serverUnreachable");
          return /sign in again/i.test(msg) ? backToStart(msg) : setError(msg);
        }
        finish();
      }
    } finally {
      setBusy(false);
    }
  };

  const heading = step === "credentials" ? t("login.title.credentials") : step === "otp" ? t("login.title.otp") : t("login.title.setPassword");
  const subtitle = step === "credentials" ? t("login.subtitle.credentials") : step === "otp" ? t("login.subtitle.otp") : t("login.subtitle.setPassword");

  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-2">
      {/* Form panel */}
      <div className="flex min-h-screen flex-col bg-surface px-5 py-5 sm:px-10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-btn text-btn-fg">
              <Sun className="h-4 w-4" strokeWidth={1.8} />
            </span>
            <span className="text-sm font-semibold tracking-tight">{t("app.name")}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <LocaleToggle />
            <ThemeToggle />
          </div>
        </div>

        <div className="flex flex-1 items-center justify-center py-10">
          <form onSubmit={submit} className="w-full max-w-sm">
            <h1 className="text-[26px] font-semibold tracking-tight text-fg">{heading}</h1>
            <p className="mt-1 text-sm text-fg-2">{subtitle}</p>

            <div key={step} className="mt-8 animate-[fade-in_200ms_ease-out]">
              {step === "credentials" && (
                <div className="space-y-4">
                  <Field label={t("login.username")} Icon={User}>
                    <input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} className="w-full bg-transparent text-base outline-none sm:text-sm" />
                  </Field>
                  <Field label={t("login.password")} Icon={Lock}>
                    <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full bg-transparent text-base outline-none sm:text-sm" />
                  </Field>
                </div>
              )}

              {step === "otp" && (
                <div className="space-y-4">
                  <p className="flex items-start gap-2.5 rounded-xl bg-subtle px-3.5 py-3 text-sm text-fg-2">
                    <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0 text-fg" strokeWidth={1.6} />
                    {t("login.codeSent", { hint: phoneHint.replace(/•/g, "") })}
                  </p>
                  {demo && <p className="rounded-xl bg-warn-bg px-3.5 py-2.5 text-xs font-medium text-warn">{t("login.demo")}</p>}
                  <input
                    autoFocus
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={8}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                    placeholder="••••••"
                    className="field h-14 text-center font-mono text-2xl tracking-[0.5em] sm:text-2xl"
                  />
                </div>
              )}

              {step === "set_password" && (
                <div className="space-y-4">
                  <p className="text-sm text-fg-2">{t("login.firstSignIn")}</p>
                  <Field label={t("login.newPassword")} Icon={KeyRound}>
                    <input autoFocus type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full bg-transparent text-base outline-none sm:text-sm" />
                  </Field>
                  <Field label={t("login.repeatPassword")} Icon={KeyRound}>
                    <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="w-full bg-transparent text-base outline-none sm:text-sm" />
                  </Field>
                </div>
              )}
            </div>

            <div aria-live="polite">
              {error && (
                <p className="mt-4 flex items-start gap-2 rounded-xl bg-bad-bg px-3.5 py-2.5 text-sm text-bad">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.8} /> {error}
                </p>
              )}
            </div>

            <button type="submit" disabled={busy} className="btn-primary mt-6 h-11 w-full sm:h-10">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {step === "credentials" ? t("login.continue") : step === "otp" ? t("login.verify") : t("login.savePassword")}
            </button>
            {step === "otp" && (
              <button type="button" onClick={() => backToStart("")} className="mt-3 w-full text-sm text-fg-2 transition hover:text-fg">
                {t("login.restart")}
              </button>
            )}
          </form>
        </div>

        <p className="flex items-center justify-center gap-1.5 text-xs text-fg-3">
          <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.6} /> {t("login.footer")}
        </p>
      </div>

      {/* Illustration panel (lg+ only, purely decorative) */}
      <div className="relative hidden overflow-hidden border-l border-line bg-gradient-to-br from-subtle to-canvas lg:flex lg:items-center lg:justify-center">
        <div
          aria-hidden
          className="absolute inset-0 opacity-60 [background-image:linear-gradient(var(--line)_1px,transparent_1px),linear-gradient(90deg,var(--line)_1px,transparent_1px)] [background-size:40px_40px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]"
        />
        <div className="relative max-w-sm px-10 text-center">
          <div aria-hidden className="mx-auto mb-10 flex h-56 w-32 flex-col items-center rounded-[28px] border border-line-strong bg-surface p-3 shadow-card">
            <span className="mb-6 h-1.5 w-10 rounded-full bg-track" />
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-btn text-btn-fg">
              <ShieldCheck className="h-7 w-7" strokeWidth={1.6} />
            </span>
            <span className="mt-6 flex gap-1.5">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <span key={i} className="h-2 w-2 rounded-full bg-fg-3" />
              ))}
            </span>
            <span className="mt-auto h-7 w-full rounded-xl bg-subtle" />
          </div>
          <p className="text-xl font-semibold tracking-tight text-fg">{t("login.panel.title")}</p>
          <p className="mt-2 text-sm text-fg-2">{t("login.panel.text")}</p>
        </div>
      </div>
    </div>
  );
}

function Field({ label, Icon, children }: { label: string; Icon: typeof User; children: React.ReactNode }) {
  return (
    <label className="block text-sm font-medium text-fg">
      {label}
      <div className="mt-1.5 flex h-11 items-center gap-2.5 rounded-xl border border-line bg-surface px-3 transition focus-within:border-fg focus-within:ring-2 focus-within:ring-ring sm:h-10">
        <Icon className="h-4 w-4 shrink-0 text-fg-3" strokeWidth={1.6} />
        {children}
      </div>
    </label>
  );
}
