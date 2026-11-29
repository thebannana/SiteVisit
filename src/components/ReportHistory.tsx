"use client";

import { History, Lock, LockOpen, PenLine } from "lucide-react";
import type { ReportEvent, SignatureEntry, SignerRole } from "@/lib/reportTypes";
import { useI18n } from "./i18n";

const ICONS = { signed: PenLine, closed: Lock, reopened: LockOpen } as const;

/** Audit trail of a report: every signing, closing and reopening with who, when and why. */
export function ReportHistory({ events }: { events: ReportEvent[] }) {
  const { t, formatDateTime } = useI18n();
  if (events.length === 0) return null;

  const role = (r: unknown) => (r === "consultant" || r === "customer" || r === "other" ? t(`cl.role.${r as SignerRole}`) : null);

  return (
    <section className="card mt-6 p-4 sm:p-5" aria-labelledby="history-title">
      <h2 id="history-title" className="flex items-center gap-2 text-sm font-semibold">
        <History className="h-4 w-4" strokeWidth={1.8} /> {t("history.title")}
      </h2>
      <ol className="mt-3 space-y-3">
        {events.map((e) => {
          const Icon = ICONS[e.type];
          const d = e.details ?? {};
          return (
            <li key={e.id} className="flex gap-3 text-sm">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line-strong text-fg-2">
                <Icon className="h-3 w-3" strokeWidth={2} />
              </span>
              <div className="min-w-0">
                {e.type === "signed" && (
                  <>
                    <p>
                      {t("history.signed", { name: String(d.signerName ?? e.actorName) })}
                      {role(d.signerRole) && <span className="text-fg-2"> · {role(d.signerRole)}</span>}
                    </p>
                    <p className="text-xs text-fg-2">
                      {Array.isArray(d.fields) && t("history.fields", { n: d.fields.length })}
                      {typeof d.phoneHint === "string" && ` · ${t("cl.smsVerified", { hint: d.phoneHint.replace(/•/g, "") })}`}
                      {d.signerName !== e.actorName && ` · ${t("history.recordedBy", { name: e.actorName })}`}
                    </p>
                  </>
                )}
                {e.type === "closed" && <p>{t("history.closed", { name: e.actorName })}</p>}
                {e.type === "reopened" && (
                  <>
                    <p className="font-medium">{t("history.reopened", { name: e.actorName })}</p>
                    {e.reason && <p className="mt-0.5 rounded-lg bg-subtle px-2.5 py-1.5 text-xs text-fg">“{e.reason}”</p>}
                    {Array.isArray(d.previousSignatures) && d.previousSignatures.length > 0 && (
                      <p className="mt-1 text-xs text-fg-2">
                        {t("history.removed", {
                          n: d.previousSignatures.length,
                          names: [...new Set((d.previousSignatures as SignatureEntry[]).map((s) => s.signerName))].join(", "),
                        })}
                      </p>
                    )}
                  </>
                )}
                <p className="text-[11px] text-fg-3">{formatDateTime(e.createdAt)}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
