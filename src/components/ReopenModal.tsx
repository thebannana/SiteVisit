"use client";

import { useEffect, useState } from "react";
import { AlertCircle, AlertTriangle, KeyRound, Loader2, LockOpen, X } from "lucide-react";
import type { ReportDetail } from "@/lib/reportTypes";
import { postJson } from "./api";
import { useI18n } from "./i18n";

/** Reopen a closed report: reason + SMS code. All signatures are removed and kept in the history. */
export function ReopenModal({
  reportId,
  signatureCount,
  onClose,
  onReopened,
}: {
  reportId: string;
  signatureCount: number;
  onClose: () => void;
  onReopened: (report: ReportDetail) => void;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [code, setCode] = useState("");
  const [request, setRequest] = useState<{ id: string; phoneHint: string; demo: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const send = async () => {
    setBusy(true);
    setError(null);
    const r = await postJson<{ reopenRequestId: string; phoneHint: string; demo: boolean }>(`/api/reports/${reportId}/reopen/start`, { reason });
    setBusy(false);
    if (r.kind === "ok") setRequest({ id: r.data.reopenRequestId, phoneHint: r.data.phoneHint, demo: r.data.demo });
    else setError(r.kind === "error" ? r.message : t("common.serverUnreachable"));
  };

  const verify = async () => {
    if (!request) return;
    setBusy(true);
    setError(null);
    const r = await postJson<{ report: ReportDetail }>(`/api/reports/${reportId}/reopen/verify`, { reopenRequestId: request.id, code });
    setBusy(false);
    if (r.kind === "ok") return onReopened(r.data.report);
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
        aria-labelledby="reopen-modal-title"
      >
        <span aria-hidden className="mx-auto -mt-2 mb-4 block h-1.5 w-10 rounded-full bg-track sm:hidden" />
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="icon-tile">
              <LockOpen className="h-5 w-5" strokeWidth={1.6} />
            </span>
            <div className="min-w-0">
              <h2 id="reopen-modal-title" className="text-base font-semibold tracking-tight">
                {t("reopen.title")}
              </h2>
              <p className="text-xs text-fg-2">{t("reopen.subtitle")}</p>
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
              <p className="flex items-start gap-2 rounded-xl bg-warn-bg px-3 py-2.5 text-xs text-warn">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
                {t("reopen.warning", { n: signatureCount })}
              </p>
              <label className="block text-sm font-medium">
                {t("reopen.reason")}
                <textarea
                  autoFocus
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={500}
                  rows={3}
                  placeholder={t("reopen.reasonPlaceholder")}
                  className="field mt-1.5 min-h-20 py-2"
                />
              </label>
              <p className="text-sm text-fg-2">{t("sign.ownPhone")}</p>
              <button type="submit" disabled={busy || reason.trim().length < 5} className="btn-primary h-11 w-full sm:h-10">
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
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LockOpen className="h-4 w-4" strokeWidth={1.8} />} {t("reopen.confirm")}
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
