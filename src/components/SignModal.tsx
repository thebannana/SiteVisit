"use client";

import { useEffect, useState } from "react";
import { AlertCircle, KeyRound, Loader2, Lock, Phone, ShieldCheck, User, X } from "lucide-react";
import type { ReportDetail } from "@/lib/reportTypes";
import { postJson } from "./api";
import { useI18n } from "./i18n";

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
  const { t } = useI18n();
  const [phone, setPhone] = useState("");
  const [signerName, setSignerName] = useState("");
  const [code, setCode] = useState("");
  const [request, setRequest] = useState<{ id: string; phoneHint: string; demo: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Esc closes, like a click on the backdrop.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const send = async () => {
    setBusy(true);
    setError(null);
    const r = await postJson<{ signRequestId: string; phoneHint: string; demo: boolean }>(`/api/reports/${reportId}/sign/start`, {
      itemIds: target.itemIds,
      phone: target.needsPhone ? phone : undefined,
      signerName: target.needsPhone ? signerName : undefined,
    });
    setBusy(false);
    if (r.kind === "ok") setRequest({ id: r.data.signRequestId, phoneHint: r.data.phoneHint, demo: r.data.demo });
    else setError(r.kind === "error" ? r.message : t("common.serverUnreachable"));
  };

  const verify = async () => {
    if (!request) return;
    setBusy(true);
    setError(null);
    const r = await postJson<{ report: ReportDetail }>(`/api/reports/${reportId}/sign/verify`, { signRequestId: request.id, code });
    setBusy(false);
    if (r.kind === "ok") return onSigned(r.data.report);
    const msg = r.kind === "error" ? r.message : t("common.serverUnreachable");
    setError(msg);
    if (/request a new one/i.test(msg)) {
      setRequest(null);
      setCode("");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="w-full rounded-t-3xl border border-line bg-surface p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-md sm:rounded-3xl sm:pb-6"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sign-modal-title"
      >
        <span aria-hidden className="mx-auto -mt-2 mb-4 block h-1.5 w-10 rounded-full bg-track sm:hidden" />
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="icon-tile">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.6} />
            </span>
            <div className="min-w-0">
              <h2 id="sign-modal-title" className="text-base font-semibold tracking-tight">
                {target.title}
              </h2>
              <p className="text-xs break-words text-fg-2">{target.subtitle}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-1.5 text-fg-3 transition hover:bg-subtle hover:text-fg" aria-label={t("common.close")}>
            <X className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (request) verify();
            else send();
          }}
          className="space-y-4"
        >
          {!request ? (
            <>
              {target.needsPhone ? (
                <>
                  <label className="block text-sm font-medium">
                    {t("sign.name")}
                    <div className="mt-1.5 flex h-11 items-center gap-2.5 rounded-xl border border-line bg-surface px-3 transition focus-within:border-fg focus-within:ring-2 focus-within:ring-ring sm:h-10">
                      <User className="h-4 w-4 shrink-0 text-fg-3" strokeWidth={1.6} />
                      <input
                        autoFocus
                        autoComplete="off"
                        value={signerName}
                        onChange={(e) => setSignerName(e.target.value)}
                        maxLength={100}
                        placeholder="Max Becker"
                        className="w-full bg-transparent text-base outline-none placeholder:text-fg-3 sm:text-sm"
                      />
                    </div>
                  </label>
                  <label className="block text-sm font-medium">
                    {t("sign.phone")}
                    <div className="mt-1.5 flex h-11 items-center gap-2.5 rounded-xl border border-line bg-surface px-3 transition focus-within:border-fg focus-within:ring-2 focus-within:ring-ring sm:h-10">
                      <Phone className="h-4 w-4 shrink-0 text-fg-3" strokeWidth={1.6} />
                      <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+49 151 2345678" className="w-full bg-transparent text-base outline-none placeholder:text-fg-3 sm:text-sm" />
                    </div>
                  </label>
                </>
              ) : (
                <p className="text-sm text-fg-2">{t("sign.ownPhone")}</p>
              )}
              <button type="submit" disabled={busy} className="btn-primary h-11 w-full sm:h-10">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" strokeWidth={1.8} />} {t("sign.send")}
              </button>
            </>
          ) : (
            <>
              {request.demo && <p className="rounded-xl bg-warn-bg px-3 py-2.5 text-xs font-medium text-warn">{t("login.demo")}</p>}
              <label className="block text-sm font-medium">
                {t("sign.codeTo", { hint: request.phoneHint.replace(/•/g, "") })}
                <input
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={8}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="••••••"
                  className="field mt-1.5 h-14 text-center font-mono text-2xl tracking-[0.5em] sm:text-2xl"
                />
              </label>
              <button type="submit" disabled={busy || code.length < 4} className="btn-primary h-11 w-full sm:h-10">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" strokeWidth={1.8} />} {t("sign.verify")}
              </button>
            </>
          )}
          <div aria-live="polite">
            {error && (
              <p className="flex items-start gap-2 rounded-xl bg-bad-bg px-3 py-2.5 text-xs text-bad">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.8} /> {error}
              </p>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
