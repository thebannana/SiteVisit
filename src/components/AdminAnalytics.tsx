"use client";

import { useEffect, useState } from "react";
import { Database, Loader2, RefreshCw } from "lucide-react";
import type { AnalyticsKPIs } from "@/lib/integrations/clickhouse";
import type { MessageKey } from "@/i18n/dictionary";
import { cn } from "@/lib/utils";
import { callApi } from "./api";
import { useI18n } from "./i18n";

type Stats = {
  reports: {
    total: number;
    drafts: number;
    closed: number;
    failedGenerations: number;
    avgHoursToClose: number | null;
    avgItems: { filled: number; verified: number; conflict: number; missing: number; total: number } | null;
  };
  users: { total: number; pendingFirstLogin: number };
  perUser: { name: string; drafts: number; closed: number }[];
  telemetry: AnalyticsKPIs | null;
};

// Grays for plain series; status colors only where the series is a status.
const STATUS = [
  { key: "verified", label: "an.status.verified", color: "var(--ok)" },
  { key: "filled", label: "an.status.filled", color: "var(--bar)" },
  { key: "conflict", label: "an.status.conflict", color: "var(--warn)" },
  { key: "missing", label: "an.status.missing", color: "var(--bar-3)" },
] as const satisfies readonly { key: string; label: MessageKey; color: string }[];

const CATEGORY: Record<string, MessageKey> = {
  meter_cabinet: "category.meter_cabinet",
  asbestos: "category.asbestos",
  dimensions: "category.dimensions",
  heating: "category.heating",
  grid_rules: "category.grid_rules",
};

export function AdminAnalytics() {
  const { t } = useI18n();
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const r = await callApi<Stats>("/api/admin/stats");
    if (r.kind === "ok") {
      setData(r.data);
      setError(null);
    } else setError(r.kind === "error" ? r.message : t("an.unreachable"));
    setLoading(false);
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!data) {
    return (
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-4 px-4 py-6 sm:px-6 sm:py-8" aria-busy={!error}>
        {error ? (
          <p className="rounded-xl bg-bad-bg px-4 py-3 text-sm text-bad" aria-live="polite">
            {error}
          </p>
        ) : (
          <>
            <p className="flex items-center gap-2 text-sm text-fg-2">
              <Loader2 className="h-4 w-4 animate-spin" /> {t("an.loading")}
            </p>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="card h-20 animate-pulse bg-subtle" />
              ))}
            </div>
          </>
        )}
      </main>
    );
  }

  const { reports, users, perUser, telemetry } = data;
  const tm = telemetry;
  const maxFlag = Math.max(1, ...(tm?.topFlagCategories.map((f) => f.count) ?? [1]));
  const maxUser = Math.max(1, ...perUser.map((u) => u.drafts + u.closed));

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{t("an.title")}</h1>
          <p className="mt-1 text-sm text-fg-2">{t("an.intro")}</p>
        </div>
        <button type="button" onClick={load} className="btn-secondary h-10 px-3.5 text-xs">
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} strokeWidth={1.8} /> {t("an.refresh")}
        </button>
      </div>
      <div aria-live="polite">{error && <p className="rounded-xl bg-bad-bg px-3.5 py-2.5 text-xs text-bad">{error}</p>}</div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Tile label={t("an.tile.reports")} value={reports.total} />
        <Tile label={t("an.tile.drafts")} value={reports.drafts} />
        <Tile label={t("an.tile.closed")} value={reports.closed} />
        <Tile label={t("an.tile.failed")} value={reports.failedGenerations} />
        <Tile label={t("an.tile.avgClose")} value={reports.avgHoursToClose === null ? "—" : `${reports.avgHoursToClose.toFixed(1)} h`} />
        <Tile label={t("an.tile.users")} value={users.total} sub={users.pendingFirstLogin ? t("an.notSignedIn", { n: users.pendingFirstLogin }) : undefined} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t("an.card.fields")}>
          {reports.avgItems ? (
            <>
              <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-track">
                {STATUS.map((s) => {
                  const v = reports.avgItems![s.key];
                  return v > 0 ? <div key={s.key} title={`${t(s.label)}: ${v.toFixed(1)}`} style={{ width: `${(v / reports.avgItems!.total) * 100}%`, backgroundColor: s.color }} /> : null;
                })}
              </div>
              <ul className="mt-4 grid grid-cols-1 gap-2 text-xs text-fg-2 sm:grid-cols-2">
                {STATUS.map((s) => (
                  <li key={s.key} className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                    <span className="min-w-0 truncate">{t(s.label)}</span>
                    <span className="ml-auto font-semibold tabular-nums text-fg">{reports.avgItems![s.key].toFixed(1)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <Empty text={t("an.empty")} />
          )}
        </Card>

        <Card title={t("an.card.perUser")}>
          {perUser.length ? (
            <ul className="space-y-3">
              {perUser.map((u) => (
                <li key={u.name} className="text-xs">
                  <div className="mb-1 flex justify-between gap-3 text-fg-2">
                    <span className="min-w-0 truncate">{u.name}</span>
                    <span className="shrink-0 tabular-nums text-fg">{t("an.perUser", { closed: u.closed, drafts: u.drafts })}</span>
                  </div>
                  <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-track">
                    <div className="bg-bar" style={{ width: `${(u.closed / maxUser) * 100}%` }} />
                    <div className="bg-bar-3" style={{ width: `${(u.drafts / maxUser) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty text={t("an.empty")} />
          )}
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-3">
        <h2 className="text-base font-semibold tracking-tight">{t("an.telemetry")}</h2>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
            tm?.source === "clickhouse" ? "bg-ok-bg text-ok" : "bg-tag-bg text-tag",
          )}
        >
          <Database className="h-3 w-3" strokeWidth={1.8} /> {tm ? (tm.source === "clickhouse" ? t("an.source.live") : t("an.source.local")) : t("an.source.none")}
        </span>
      </div>

      {tm ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Tile label={t("an.tile.runs")} value={tm.totalRuns} />
            <Tile label={t("an.tile.duration")} value={tm.totalRuns ? `${(tm.avgDurationMs / 1000).toFixed(1)} s` : "—"} />
            <Tile label={t("an.tile.filled")} value={tm.totalRuns ? tm.avgFilledCount.toFixed(1) : "—"} />
            <Tile label={t("an.tile.conflicts")} value={tm.totalRuns ? tm.avgConflictCount.toFixed(1) : "—"} />
            <Tile label={t("an.tile.missing")} value={tm.totalRuns ? tm.avgMissingCount.toFixed(1) : "—"} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={t("an.card.flags")}>
              {tm.topFlagCategories.length ? (
                <ul className="space-y-3">
                  {tm.topFlagCategories.map((f) => (
                    <li key={f.category} className="text-xs">
                      <div className="mb-1 flex justify-between text-fg-2">
                        <span>{CATEGORY[f.category] ? t(CATEGORY[f.category]) : f.category}</span>
                        <span className="tabular-nums text-fg">{f.count}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-track">
                        <div className="h-full rounded-full bg-bar" style={{ width: `${(f.count / maxFlag) * 100}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty text={t("an.empty")} />
              )}
            </Card>
            <Card title={t("an.card.recent")}>
              {tm.recentRuns.length ? (
                <div className="-mx-1 overflow-x-auto">
                  <table className="w-full min-w-[22rem] text-xs">
                    <thead className="text-left text-[10px] tracking-wider text-fg-3 uppercase">
                      <tr>
                        <th className="px-1 py-1.5 font-semibold">{t("an.col.when")}</th>
                        <th className="px-1 py-1.5 text-right font-semibold">{t("an.col.filled")}</th>
                        <th className="px-1 py-1.5 text-right font-semibold">{t("an.col.conflicts")}</th>
                        <th className="px-1 py-1.5 text-right font-semibold">{t("an.col.missing")}</th>
                        <th className="px-1 py-1.5 text-right font-semibold">{t("an.col.duration")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line tabular-nums">
                      {tm.recentRuns.map((r) => (
                        <tr key={r.runId}>
                          <td className="px-1 py-2 text-fg-2">{r.createdAt}</td>
                          <td className="px-1 py-2 text-right">{r.filledCount}</td>
                          <td className="px-1 py-2 text-right">{r.conflictCount}</td>
                          <td className="px-1 py-2 text-right">{r.missingCount}</td>
                          <td className="px-1 py-2 text-right">{(r.durationMs / 1000).toFixed(1)} s</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty text={t("an.empty")} />
              )}
            </Card>
          </div>
        </>
      ) : (
        <Card title={t("an.card.telemetry")}>
          <p className="text-xs text-fg-2">{t("an.telemetryFailed")}</p>
        </Card>
      )}
    </main>
  );
}

function Tile({ label, value, sub }: { label: string; value: number | string; sub?: string }) {
  return (
    <div className="card min-w-0 px-4 py-3.5">
      <p className="line-clamp-2 min-h-8 text-xs leading-4 text-fg-2">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
      {sub && <p className="truncate text-[11px] text-fg-3">{sub}</p>}
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card min-w-0 p-5">
      <h3 className="mb-4 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

const Empty = ({ text }: { text: string }) => <p className="text-xs text-fg-3">{text}</p>;
