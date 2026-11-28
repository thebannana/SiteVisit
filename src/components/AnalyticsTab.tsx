"use client";

import { useEffect, useState } from "react";
import { Activity, Clock, Database, Loader2, MessageSquare, RefreshCw, ShieldAlert, Target, Timer } from "lucide-react";
import { cn } from "@/lib/utils";
import { callApi } from "./api";
import { MOCK_ANALYTICS, type AnalyticsPayload } from "./mockData";

// Categorical slots 1–3 of the validated reference palette (blue, orange, aqua).
const SERIES = ["#2a78d6", "#eb6834", "#1baf7a"] as const;

/** Merge whatever the route returns over the mock so partial payloads still render. */
function normalize(raw: unknown): AnalyticsPayload {
  if (!raw || typeof raw !== "object") return MOCK_ANALYTICS;
  const r = raw as Partial<AnalyticsPayload>;
  return {
    source: "clickhouse",
    kpis: { ...MOCK_ANALYTICS.kpis, ...(r.kpis ?? {}) },
    stageLatency: Array.isArray(r.stageLatency) && r.stageLatency.length ? r.stageLatency : MOCK_ANALYTICS.stageLatency,
    evalByVisit: Array.isArray(r.evalByVisit) && r.evalByVisit.length ? r.evalByVisit : MOCK_ANALYTICS.evalByVisit,
    fieldAccuracy: Array.isArray(r.fieldAccuracy) && r.fieldAccuracy.length ? r.fieldAccuracy : MOCK_ANALYTICS.fieldAccuracy,
    recentRuns: Array.isArray(r.recentRuns) ? r.recentRuns : MOCK_ANALYTICS.recentRuns,
  };
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export function AnalyticsTab() {
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const r = await callApi<unknown>("/api/integrations/analytics");
    if (r.kind === "ok") {
      setData(normalize(r.data));
      setNote(null);
    } else {
      setData(MOCK_ANALYTICS);
      setNote(r.kind === "unavailable" ? "Analytics route not live yet — showing benchmark mock data." : `Analytics error (${r.message}) — showing mock data.`);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading analytics…
      </div>
    );
  }

  const k = data.kpis;
  const maxLatency = Math.max(...data.stageLatency.map((s) => s.p95Ms));

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Benchmark & Analytics</h1>
          <p className="text-xs text-slate-500">Pipeline quality against the 3 reference visits, plus live telemetry.</p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold",
              data.source === "clickhouse" ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700",
            )}
          >
            <Database className="h-3 w-3" /> {data.source === "clickhouse" ? "Live · ClickHouse" : "Mock data"}
          </span>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> Refresh
          </button>
        </div>
      </div>
      {note && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200">{note}</p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Kpi icon={Activity} label="Pipeline runs" value={k.totalRuns.toLocaleString()} />
        <Kpi icon={Timer} label="Avg. duration" value={secs(k.avgDurationMs)} />
        <Kpi icon={Target} label="Avg. fill rate" value={pct(k.avgFillRate)} />
        <Kpi icon={ShieldAlert} label="Conflicts caught" value={k.conflictsCaught.toLocaleString()} />
        <Kpi icon={MessageSquare} label="Homeowner SMS" value={k.smsSent.toLocaleString()} />
        <Kpi icon={Clock} label="Saved / visit" value={`${k.minutesSavedPerVisit} min`} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Stage latency" subtitle="p50 bar, p95 marker">
          <div className="space-y-3">
            {data.stageLatency.map((s) => (
              <div key={s.stage} className="group" title={`${s.stage}: p50 ${secs(s.p50Ms)}, p95 ${secs(s.p95Ms)}`}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-slate-700">{s.stage}</span>
                  <span className="tabular-nums text-slate-500">
                    {secs(s.p50Ms)} <span className="text-slate-400">/ p95 {secs(s.p95Ms)}</span>
                  </span>
                </div>
                <div className="relative h-3 rounded-r bg-slate-100">
                  <div className="h-full rounded-r-[4px] group-hover:brightness-110" style={{ width: `${(s.p50Ms / maxLatency) * 100}%`, background: SERIES[0] }} />
                  <div className="absolute top-[-2px] h-4 w-0.5 bg-slate-700" style={{ left: `${(s.p95Ms / maxLatency) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Eval against reference visits" subtitle="Precision · recall · fill rate">
          <Legend items={["Precision", "Recall", "Fill rate"]} />
          <div className="mt-3 space-y-4">
            {data.evalByVisit.map((v) => (
              <div key={v.visitId}>
                <p className="mb-1 text-xs font-medium text-slate-700">{v.label}</p>
                <div className="space-y-[2px]">
                  {([v.precision, v.recall, v.fillRate] as const).map((val, i) => (
                    <div key={i} className="flex items-center gap-2" title={`${["Precision", "Recall", "Fill rate"][i]}: ${pct(val)}`}>
                      <div className="h-2.5 flex-1 rounded-r bg-slate-100">
                        <div className="h-full rounded-r-[4px] hover:brightness-110" style={{ width: pct(val), background: SERIES[i] }} />
                      </div>
                      <span className="w-9 text-right text-[11px] tabular-nums text-slate-600">{pct(val)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Accuracy by field type" subtitle="Against hand-labelled ground truth">
          <div className="space-y-3">
            {data.fieldAccuracy.map((f) => (
              <div key={f.category} title={`${f.category}: ${pct(f.accuracy)} (n=${f.samples})`}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-slate-700">{f.category}</span>
                  <span className="tabular-nums text-slate-500">
                    {pct(f.accuracy)} <span className="text-slate-400">n={f.samples}</span>
                  </span>
                </div>
                <div className="h-3 rounded-r bg-slate-100">
                  <div className="h-full rounded-r-[4px]" style={{ width: pct(f.accuracy), background: SERIES[0] }} />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Recent runs">
          {data.recentRuns.length === 0 ? (
            <p className="text-xs text-slate-400">No runs recorded yet.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] uppercase text-slate-400">
                <tr>
                  <th className="pb-2 font-medium">Run</th>
                  <th className="pb-2 font-medium">Visit</th>
                  <th className="pb-2 font-medium">Time</th>
                  <th className="pb-2 text-right font-medium">Duration</th>
                  <th className="pb-2 text-right font-medium">Filled</th>
                  <th className="pb-2 text-right font-medium">Missing</th>
                  <th className="pb-2 text-right font-medium">Conflicts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {data.recentRuns.map((r) => (
                  <tr key={r.runId}>
                    <td className="py-1.5 font-mono text-[11px]">{r.runId}</td>
                    <td className="py-1.5">{r.visitId}</td>
                    <td className="py-1.5 text-slate-500">{new Date(r.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td>
                    <td className="py-1.5 text-right tabular-nums">{secs(r.durationMs)}</td>
                    <td className="py-1.5 text-right tabular-nums">{r.filled}</td>
                    <td className="py-1.5 text-right tabular-nums">{r.missing}</td>
                    <td className="py-1.5 text-right tabular-nums">{r.conflicts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}

function Kpi({ icon: Icon, label, value }: { icon: typeof Activity; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <p className="flex items-center gap-1 text-[11px] text-slate-500">
        <Icon className="h-3.5 w-3.5" /> {label}
      </p>
      <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{value}</p>
    </div>
  );
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {subtitle && <p className="mb-3 text-[11px] text-slate-500">{subtitle}</p>}
      {!subtitle && <div className="mb-3" />}
      {children}
    </section>
  );
}

function Legend({ items }: { items: string[] }) {
  return (
    <div className="flex flex-wrap gap-3">
      {items.map((label, i) => (
        <span key={label} className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: SERIES[i] }} />
          {label}
        </span>
      ))}
    </div>
  );
}
