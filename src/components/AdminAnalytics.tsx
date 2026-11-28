"use client";

import { useEffect, useState } from "react";
import { Database, Loader2, RefreshCw } from "lucide-react";
import type { AnalyticsKPIs } from "@/lib/integrations/clickhouse";
import { cn } from "@/lib/utils";
import { callApi } from "./api";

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

const BAR = "#2a78d6"; // categorical slot 1 of the reference palette
const STATUS = [
  { key: "verified", label: "Verified by user", color: "#1baf7a" },
  { key: "filled", label: "Filled by copilot", color: "#2a78d6" },
  { key: "conflict", label: "Conflict", color: "#eb6834" },
  { key: "missing", label: "Missing", color: "#c9cdd4" },
] as const;
const CATEGORY: Record<string, string> = {
  meter_cabinet: "Meter cabinet",
  asbestos: "Asbestos",
  dimensions: "Dimensions",
  heating: "Heating",
  grid_rules: "Grid rules",
};

export function AdminAnalytics() {
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const r = await callApi<Stats>("/api/admin/stats");
    if (r.kind === "ok") {
      setData(r.data);
      setError(null);
    } else setError(r.kind === "error" ? r.message : "Analytics are not reachable.");
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);

  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-500">
        {error ?? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading analytics…
          </>
        )}
      </div>
    );
  }

  const { reports, users, perUser, telemetry } = data;
  const t = telemetry;
  const maxFlag = Math.max(1, ...(t?.topFlagCategories.map((f) => f.count) ?? [1]));
  const maxUser = Math.max(1, ...perUser.map((u) => u.drafts + u.closed));

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Analytics</h1>
          <p className="text-sm text-slate-500">Reports from the app database and pipeline telemetry from ClickHouse.</p>
        </div>
        <button type="button" onClick={load} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> Refresh
        </button>
      </div>
      {error && <p className="text-xs text-rose-600">{error}</p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Tile label="Reports" value={reports.total} />
        <Tile label="Drafts" value={reports.drafts} />
        <Tile label="Closed" value={reports.closed} />
        <Tile label="Failed generations" value={reports.failedGenerations} />
        <Tile label="Avg. time to close" value={reports.avgHoursToClose === null ? "—" : `${reports.avgHoursToClose.toFixed(1)} h`} />
        <Tile label="Users" value={users.total} sub={users.pendingFirstLogin ? `${users.pendingFirstLogin} not signed in yet` : undefined} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Checklist fields per report (average)">
          {reports.avgItems ? (
            <>
              <div className="flex h-5 gap-0.5 overflow-hidden rounded">
                {STATUS.map((s) => {
                  const v = reports.avgItems![s.key];
                  return v > 0 ? (
                    <div key={s.key} title={`${s.label}: ${v.toFixed(1)}`} style={{ width: `${(v / reports.avgItems!.total) * 100}%`, backgroundColor: s.color }} />
                  ) : null;
                })}
              </div>
              <ul className="mt-3 grid grid-cols-2 gap-1.5 text-xs text-slate-600">
                {STATUS.map((s) => (
                  <li key={s.key} className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: s.color }} />
                    {s.label}
                    <span className="ml-auto font-semibold tabular-nums text-slate-900">{reports.avgItems![s.key].toFixed(1)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <Empty />
          )}
        </Card>

        <Card title="Reports per user">
          {perUser.length ? (
            <ul className="space-y-2">
              {perUser.map((u) => (
                <li key={u.name} className="text-xs">
                  <div className="mb-0.5 flex justify-between text-slate-600">
                    <span>{u.name}</span>
                    <span className="tabular-nums text-slate-900">
                      {u.closed} closed · {u.drafts} draft{u.drafts === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="flex h-2 gap-0.5">
                    <div className="rounded-l bg-[#1baf7a]" style={{ width: `${(u.closed / maxUser) * 100}%` }} />
                    <div className="rounded-r bg-[#c9cdd4]" style={{ width: `${(u.drafts / maxUser) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty />
          )}
        </Card>
      </div>

      <div className="flex items-center gap-2 pt-2">
        <h2 className="text-sm font-bold text-slate-900">Pipeline telemetry</h2>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
            t?.source === "clickhouse" ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700",
          )}
        >
          <Database className="h-3 w-3" /> {t ? (t.source === "clickhouse" ? "Live · ClickHouse" : "Local file (ClickHouse not connected)") : "Unavailable"}
        </span>
      </div>

      {t ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Tile label="Pipeline runs" value={t.totalRuns} />
            <Tile label="Avg. duration" value={t.totalRuns ? `${(t.avgDurationMs / 1000).toFixed(1)} s` : "—"} />
            <Tile label="Avg. filled" value={t.totalRuns ? t.avgFilledCount.toFixed(1) : "—"} />
            <Tile label="Avg. conflicts" value={t.totalRuns ? t.avgConflictCount.toFixed(1) : "—"} />
            <Tile label="Avg. missing" value={t.totalRuns ? t.avgMissingCount.toFixed(1) : "—"} />
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Most common red flags">
              {t.topFlagCategories.length ? (
                <ul className="space-y-2">
                  {t.topFlagCategories.map((f) => (
                    <li key={f.category} className="text-xs">
                      <div className="mb-0.5 flex justify-between text-slate-600">
                        <span>{CATEGORY[f.category] ?? f.category}</span>
                        <span className="tabular-nums text-slate-900">{f.count}</span>
                      </div>
                      <div className="h-2 rounded" style={{ width: `${(f.count / maxFlag) * 100}%`, backgroundColor: BAR }} />
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty />
              )}
            </Card>
            <Card title="Recent runs">
              {t.recentRuns.length ? (
                <table className="w-full text-xs">
                  <thead className="text-left text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-1 font-semibold">When</th>
                      <th className="py-1 text-right font-semibold">Filled</th>
                      <th className="py-1 text-right font-semibold">Conflicts</th>
                      <th className="py-1 text-right font-semibold">Missing</th>
                      <th className="py-1 text-right font-semibold">Duration</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {t.recentRuns.map((r) => (
                      <tr key={r.runId}>
                        <td className="py-1.5 text-slate-600">{r.createdAt}</td>
                        <td className="py-1.5 text-right">{r.filledCount}</td>
                        <td className="py-1.5 text-right">{r.conflictCount}</td>
                        <td className="py-1.5 text-right">{r.missingCount}</td>
                        <td className="py-1.5 text-right">{(r.durationMs / 1000).toFixed(1)} s</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <Empty />
              )}
            </Card>
          </div>
        </>
      ) : (
        <Card title="Telemetry">
          <p className="text-xs text-slate-500">Telemetry could not be loaded.</p>
        </Card>
      )}
    </main>
  );
}

function Tile({ label, value, sub }: { label: string; value: number | string; sub?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className="mt-0.5 text-2xl font-bold tabular-nums text-slate-900">{value}</p>
      {sub && <p className="text-[10px] text-slate-400">{sub}</p>}
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 className="mb-3 text-xs font-semibold text-slate-700">{title}</h3>
      {children}
    </section>
  );
}

const Empty = () => <p className="text-xs text-slate-400">No data yet. It appears once reports are generated.</p>;
