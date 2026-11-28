"use client";

import { useState } from "react";
import { KeyRound, Loader2, Lock, Phone, ShieldCheck, X } from "lucide-react";
import type { ReportDetail } from "@/lib/reportTypes";
import { postJson } from "./api";

export type SignTarget = {
  itemIds: string[];
  title: string;
  subtitle: string;
  /** Customer / other-person signatures: the code goes to a number typed in here. */
  needsPhone: boolean;
};

export function SignModal({
  reportId,
  target,
  onClose,
  onSigned,
}: {
  reportId: string;
  target: SignTarget;
  onClose: () => void;
  onSigned: (report: ReportDetail) => void;
}) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [request, setRequest] = useState<{ id: string; phoneHint: string; demo: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setError(null);
    const r = await postJson<{ signRequestId: string; phoneHint: string; demo: boolean }>(`/api/reports/${reportId}/sign/start`, {
      itemIds: target.itemIds,
      phone: target.needsPhone ? phone : undefined,
    });
    setBusy(false);
    if (r.kind === "ok") setRequest({ id: r.data.signRequestId, phoneHint: r.data.phoneHint, demo: r.data.demo });
    else setError(r.kind === "error" ? r.message : "The server is not reachable.");
  };

  const verify = async () => {
    if (!request) return;
    setBusy(true);
    setError(null);
    const r = await postJson<{ report: ReportDetail }>(`/api/reports/${reportId}/sign/verify`, { signRequestId: request.id, code });
    setBusy(false);
    if (r.kind === "ok") return onSigned(r.data.report);
    const msg = r.kind === "error" ? r.message : "The server is not reachable.";
    setError(msg);
    if (/request a new one/i.test(msg)) {
      setRequest(null);
      setCode("");
    }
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
              <h2 className="text-base font-semibold text-slate-900">{target.title}</h2>
              <p className="text-xs text-slate-500">{target.subtitle}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (request) verify();
            else send();
          }}
          className="space-y-3"
        >
          {!request ? (
            <>
              {target.needsPhone ? (
                <label className="block text-xs font-medium text-slate-700">
                  Signer’s mobile number
                  <div className="mt-1 flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 focus-within:border-violet-500">
                    <Phone className="h-4 w-4 text-slate-400" />
                    <input autoFocus type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+49 151 2345678" className="w-full text-sm outline-none" />
                  </div>
                </label>
              ) : (
                <p className="text-xs text-slate-600">We’ll text a one-time code to the phone number on your account to confirm it’s you signing.</p>
              )}
              <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 py-2 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />} Send code
              </button>
            </>
          ) : (
            <>
              {request.demo && <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">Demo mode: no SMS was sent. Use code 123456.</p>}
              <label className="block text-xs font-medium text-slate-700">
                Code sent to the phone ending in {request.phoneHint.replace(/•/g, "")}
                <input
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={8}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="••••••"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-lg tracking-[0.5em] outline-none focus:border-violet-500"
                />
              </label>
              <button type="submit" disabled={busy || code.length < 4} className="flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 py-2 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />} Verify & sign
              </button>
            </>
          )}
          {error && <p className="text-xs text-rose-600">{error}</p>}
        </form>
      </div>
    </div>
  );
}
