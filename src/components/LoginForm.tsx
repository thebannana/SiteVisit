"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2, Lock, MessageSquareText, Sun, User } from "lucide-react";
import { postJson } from "./api";

type Step = "credentials" | "otp" | "set_password";

export function LoginForm() {
  const router = useRouter();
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
        if (r.kind !== "ok") return setError(r.kind === "error" ? r.message : "The server is not reachable.");
        setPhoneHint(r.data.phoneHint);
        setDemo(r.data.demo);
        setStep("otp");
      } else if (step === "otp") {
        const r = await postJson<{ next: "done" | "set_password" }>("/api/auth/verify", { code });
        if (r.kind !== "ok") {
          const msg = r.kind === "error" ? r.message : "The server is not reachable.";
          return /sign in again/i.test(msg) ? backToStart(msg) : setError(msg);
        }
        if (r.data.next === "set_password") setStep("set_password");
        else finish();
      } else {
        const r = await postJson<{ next: "done" }>("/api/auth/set-password", { password: newPassword, confirm });
        if (r.kind !== "ok") {
          const msg = r.kind === "error" ? r.message : "The server is not reachable.";
          return /sign in again/i.test(msg) ? backToStart(msg) : setError(msg);
        }
        finish();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 to-sky-50 p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white p-7 shadow-xl ring-1 ring-slate-200">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-sky-600 text-white">
            <Sun className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">Site Visit Copilot</h1>
            <p className="text-xs text-slate-500">
              {step === "credentials" ? "Sign in to continue" : step === "otp" ? "Step 2 of 2 · SMS code" : "Choose your own password"}
            </p>
          </div>
        </div>

        {step === "credentials" && (
          <div className="space-y-3">
            <Field label="Username or email" Icon={User}>
              <input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} className="w-full text-sm outline-none" />
            </Field>
            <Field label="Password" Icon={Lock}>
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full text-sm outline-none" />
            </Field>
          </div>
        )}

        {step === "otp" && (
          <div className="space-y-3">
            <p className="flex items-start gap-2 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">
              <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0" /> We sent a 6-digit code to your phone ending in {phoneHint.replace(/•/g, "")}.
            </p>
            {demo && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Demo mode: no SMS was sent. Use code 123456.</p>}
            <input
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={8}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              placeholder="••••••"
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-center font-mono text-xl tracking-[0.5em] outline-none focus:border-sky-500"
            />
          </div>
        )}

        {step === "set_password" && (
          <div className="space-y-3">
            <p className="text-xs text-slate-600">This is your first sign-in. Replace the temporary password with your own: at least 10 characters, letters and numbers.</p>
            <Field label="New password" Icon={KeyRound}>
              <input autoFocus type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full text-sm outline-none" />
            </Field>
            <Field label="Repeat new password" Icon={KeyRound}>
              <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="w-full text-sm outline-none" />
            </Field>
          </div>
        )}

        {error && <p className="mt-3 text-xs text-rose-600">{error}</p>}

        <button
          type="submit"
          disabled={busy}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {step === "credentials" ? "Continue" : step === "otp" ? "Verify code" : "Save password & sign in"}
        </button>
        {step === "otp" && (
          <button type="button" onClick={() => backToStart("")} className="mt-2 w-full text-xs text-slate-500 hover:text-slate-800">
            Didn’t get a code? Start again
          </button>
        )}
      </form>
    </div>
  );
}

function Field({ label, Icon, children }: { label: string; Icon: typeof User; children: React.ReactNode }) {
  return (
    <label className="block text-xs font-medium text-slate-700">
      {label}
      <div className="mt-1 flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 focus-within:border-sky-500">
        <Icon className="h-4 w-4 text-slate-400" />
        {children}
      </div>
    </label>
  );
}
