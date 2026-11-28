"use client";

import { useEffect, useState } from "react";
import { Activity, Clock, Database, Loader2, MessageSquare, RefreshCw, ShieldAlert, Target, Timer } from "lucide-react";
import { cn } from "@/lib/utils";
import { callApi } from "./api";
import { MOCK_ANALYTICS, type AnalyticsPayload } from "./mockData";

// Monochrome series (primary foreground, muted gray, light gray)
const SERIES = ["var(--accent-bg)", "#71717a", "#d4d4d8"] as const;

function normalize(raw: unknown): AnalyticsPayload {
  if (!raw || typeof raw !== "object") return MOCK_ANALYTICS;
  const r = raw as Partial<AnalyticsPayload> & {
    totalRuns?: number;
    avgDurationMs?: number;
    avgAccuracy?: number;
    avgConflictCount?: number;
    source?: string;
  };
  return {
    source: r.source === "clickhouse" ? "clickhouse" : "mock",
    kpis: {
      ...MOCK_ANALYTICS.kpis,
      ...(r.kpis ?? {}),
      ...(typeof r.totalRuns === "number" ? { totalRuns: r.totalRuns } : {}),
      ...(typeof r.avgDurationMs === "number" && r.avgDurationMs > 0 ? { avgDurationMs: r.avgDurationMs } : {}),
    },
    stageLatency: Array.isArray(r.stageLatency) && r.stageLatency.length ? r.stageLatency : MOCK_ANALYTICS.stageLatency,
    evalByVisit: Array.isArray(r.evalByVisit) && r.evalByVisit.length ? r.evalByVisit : MOCK_ANALYTICS.evalByVisit,
    fieldAccuracy: Array.isArray(r.fieldAccuracy) && r.fieldAccuracy.length ? r.fieldAccuracy : MOCK_ANALYTICS.fieldAccuracy,
    recentRuns: Array.isArray(r.recentRuns) && r.recentRuns.length ? r.recentRuns : MOCK_ANALYTICS.recentRuns,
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
      setNote(
        r.kind === "unavailable"
          ? "Analytics route offline — showing benchmark mock data."
          : `Analytics error (${r.message}) — showing mock data.`,
      );
    }
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-[var(--text-secondary)]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading analytics…
      </div>
    );
  }

  const k = data.kpis;
  const maxLatency = Math.max(...data.stageLatency.map((s) => s.p95Ms), 1);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-[28px]">
            Benchmark & Analytics
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Pipeline quality against the 3 reference visits, plus live telemetry.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium"
            style={
              data.source === "clickhouse"
                ? { backgroundColor: "var(--status-success-bg)", color: "var(--status-success-fg)" }
                : { backgroundColor: "var(--status-neutral-bg)", color: "var(--status-neutral-fg)" }
            }
          >
            <Database className="h-3.5 w-3.5" /> {data.source === "clickhouse" ? "Live · ClickHouse" : "Local / Mock"}
          </span>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="focus-mono inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-60"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> Refresh
          </button>
        </div>
      </div>

      {note && (
        <p
          className="rounded-2xl px-4 py-2.5 text-xs font-medium"
          style={{ backgroundColor: "var(--status-warning-bg)", color: "var(--status-warning-fg)" }}
        >
          {note}
        </p>
      )}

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
              <div key={s.stage} title={`${s.stage}: p50 ${secs(s.p50Ms)}, p95 ${secs(s.p95Ms)}`}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-[var(--text-primary)]">{s.stage}</span>
                  <span className="tabular-nums text-[var(--text-secondary)]">
                    {secs(s.p50Ms)} <span className="text-[var(--text-tertiary)]">/ p95 {secs(s.p95Ms)}</span>
                  </span>
                </div>
                <div className="relative h-2.5 rounded-full bg-[var(--bg-subtle)]">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${(s.p50Ms / maxLatency) * 100}%`, background: SERIES[0] }}
                  />
                  <div
                    className="absolute -top-0.5 h-3.5 w-0.5 bg-[var(--text-primary)]"
                    style={{ left: `${(s.p95Ms / maxLatency) * 100}%` }}
                  />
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
                <p className="mb-1 text-xs font-medium text-[var(--text-primary)]">{v.label}</p>
                <div className="space-y-1">
                  {([v.precision, v.recall, v.fillRate] as const).map((val, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <div className="h-2 flex-1 rounded-full bg-[var(--bg-subtle)]">
                        <div className="h-full rounded-full" style={{ width: pct(val), background: SERIES[i] }} />
                      </div>
                      <span className="w-9 text-right text-[11px] tabular-nums text-[var(--text-secondary)]">
                        {pct(val)}
                      </span>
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
              <div key={f.category}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-[var(--text-primary)]">{f.category}</span>
                  <span className="tabular-nums text-[var(--text-secondary)]">
                    {pct(f.accuracy)} <span className="text-[var(--text-tertiary)]">n={f.samples}</span>
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[var(--bg-subtle)]">
                  <div className="h-full rounded-full" style={{ width: pct(f.accuracy), background: SERIES[0] }} />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Recent runs">
          {data.recentRuns.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)]">No runs recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[10px] uppercase text-[var(--text-tertiary)]">
                  <tr>
                    <th className="pb-2 font-medium">Run</th>
                    <th className="pb-2 font-medium">Visit</th>
                    <th className="pb-2 text-right font-medium">Duration</th>
                    <th className="pb-2 text-right font-medium">Filled</th>
                    <th className="pb-2 text-right font-medium">Missing</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
                  {data.recentRuns.map((r) => (
                    <tr key={r.runId}>
                      <td className="py-2 font-mono text-[11px]">{r.runId}</td>
                      <td className="py-2">{r.visitId}</td>
                      <td className="py-2 text-right tabular-nums">{secs(r.durationMs)}</td>
                      <td className="py-2 text-right tabular-nums">{r.filled}</td>
                      <td className="py-2 text-right tabular-nums">{r.missing}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function Kpi({ icon: Icon, label, value }: { icon: typeof Activity; label: string; value: string }) {
  return (
    <div
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
      style={{ boxShadow: "var(--shadow-soft)" }}
    >
      <p className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
        <Icon className="h-3.5 w-3.5" strokeWidth={1.6} /> {label}
      </p>
      <p className="mt-1.5 text-xl font-semibold tabular-nums text-[var(--text-primary)]">{value}</p>
    </div>
  );
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
      style={{ boxShadow: "var(--shadow-soft)" }}
    >
      <h2 className="text-base font-semibold text-[var(--text-primary)]">{title}</h2>
      {subtitle ? (
        <p className="mb-4 text-xs text-[var(--text-secondary)]">{subtitle}</p>
      ) : (
        <div className="mb-4" />
      )}
      {children}
    </section>
  );
}

function Legend({ items }: { items: string[] }) {
  return (
    <div className="flex flex-wrap gap-3">
      {items.map((label, i) => (
        <span key={label} className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: SERIES[i] }} />
          {label}
        </span>
      ))}
    </div>
  );
}
