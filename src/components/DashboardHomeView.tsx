"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Mic,
  Plus,
  StickyNote,
} from "lucide-react";
import { callApi } from "./api";
import type { Entry, EntryType } from "./entriesStore";
import { useI18n } from "./i18n";
import { StatusBadge } from "./StatusBadge";

interface Props {
  entries: Entry[];
  onNewEntry: () => void;
  onOpenEntry: (entry: Entry) => void;
  onViewHistory: () => void;
}

interface AnalyticsSummary {
  totalRuns?: number;
  source?: string;
}

const TYPE_ICON: Record<EntryType, typeof ImageIcon> = {
  image: ImageIcon,
  audio: Mic,
  transcript: FileText,
  notes: StickyNote,
};

const WEEK_BARS = [
  { day: "Mon", count: 3 },
  { day: "Tue", count: 5 },
  { day: "Wed", count: 2 },
  { day: "Thu", count: 6 },
  { day: "Fri", count: 4 },
  { day: "Sat", count: 1 },
  { day: "Sun", count: 2 },
];

export function DashboardHomeView({ entries, onNewEntry, onOpenEntry, onViewHistory }: Props) {
  const { t, formatRelative } = useI18n();
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);

  useEffect(() => {
    let active = true;
    callApi<AnalyticsSummary>("/api/integrations/analytics").then((r) => {
      if (active && r.kind === "ok") setAnalytics(r.data);
    });
    return () => {
      active = false;
    };
  }, []);

  const totalCount = Math.max(entries.length, analytics?.totalRuns ?? 0);
  const inProgress = entries.filter((e) => e.status === "draft" || e.status === "processing");
  const completedCount = entries.filter((e) => e.status === "completed").length;
  const maxBar = Math.max(...WEEK_BARS.map((b) => b.count), 1);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Black Monochrome Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[#09090B] p-6 text-white shadow-sm dark:bg-[#141417] sm:p-8">
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage: "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.22) 1px, transparent 0)",
            backgroundSize: "22px 22px",
          }}
        />
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-xl">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">{t("heroTitle")}</h1>
            <p className="mt-1.5 text-sm text-zinc-300">{t("heroDesc")}</p>
          </div>
          <button
            type="button"
            onClick={onNewEntry}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-medium text-[#09090B] transition-transform hover:bg-zinc-100 active:scale-[0.98] sm:h-10"
          >
            <Plus className="h-4 w-4" strokeWidth={2} />
            {t("newEntry")}
          </button>
        </div>
      </section>

      {/* 3 KPI Stat Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCard
          icon={FolderOpen}
          label={t("kpiTotal")}
          value={totalCount}
          meta={analytics?.source === "clickhouse" ? t("kpiMetaLive") : t("kpiMetaLocal")}
        />
        <KpiCard icon={Clock} label={t("kpiInProgress")} value={inProgress.length} meta={t("kpiMetaLocal")} />
        <KpiCard icon={CheckCircle2} label={t("kpiCompleted")} value={completedCount} meta={t("kpiMetaLocal")} />
      </section>

      {/* Continue where you left off */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">{t("continueTitle")}</h2>
          <button
            type="button"
            onClick={onViewHistory}
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {t("viewAll")} <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {inProgress.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center text-sm text-[var(--text-secondary)]">
            {t("continueEmpty")}
          </div>
        ) : (
          <div className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible lg:grid-cols-3">
            {inProgress.slice(0, 3).map((entry) => {
              const Icon = TYPE_ICON[entry.type];
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onOpenEntry(entry)}
                  className="focus-mono flex min-w-[270px] snap-start flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left transition-all hover:border-[var(--border-strong)] hover:shadow-sm sm:min-w-0"
                  style={{ boxShadow: "var(--shadow-soft)" }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                      <Icon className="h-[18px] w-[18px]" strokeWidth={1.6} />
                    </div>
                    <StatusBadge status={entry.status === "processing" ? "conflict" : "filled"} />
                  </div>
                  <div className="mt-3 min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{entry.title}</p>
                    <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">{entry.excerpt}</p>
                  </div>
                  <div className="mt-4 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                      <span className="tabular-nums">{entry.progress}%</span>
                      <span>{formatRelative(entry.updatedAt)}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent-bg)] transition-all"
                        style={{ width: `${entry.progress}%` }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Compact Monochrome Weekly Chart + Recent Activity */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
          style={{ boxShadow: "var(--shadow-soft)" }}
        >
          <h3 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">{t("weeklyChartTitle")}</h3>
          <div className="mt-6 flex h-36 items-end gap-3">
            {WEEK_BARS.map((b) => (
              <div key={b.day} className="flex flex-1 flex-col items-center gap-2">
                <div className="flex h-24 w-full items-end rounded-lg bg-[var(--bg-subtle)] p-1">
                  <div
                    className="w-full rounded-md bg-[var(--accent-bg)] transition-all"
                    style={{ height: `${Math.max(12, Math.round((b.count / maxBar) * 100))}%` }}
                  />
                </div>
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">{b.day}</span>
              </div>
            ))}
          </div>
        </div>

        <div
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
          style={{ boxShadow: "var(--shadow-soft)" }}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">{t("recentActivityTitle")}</h3>
            <button
              type="button"
              onClick={onViewHistory}
              className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {t("viewAll")}
            </button>
          </div>
          <div className="mt-3 divide-y divide-[var(--border-subtle)]">
            {entries.slice(0, 4).map((entry) => {
              const Icon = TYPE_ICON[entry.type];
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onOpenEntry(entry)}
                  className="flex w-full items-center gap-3 py-3 text-left transition-colors hover:opacity-80"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                    <Icon className="h-4 w-4" strokeWidth={1.6} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[var(--text-primary)]">{entry.title}</p>
                    <p className="truncate text-xs text-[var(--text-secondary)]">{formatRelative(entry.updatedAt)}</p>
                  </div>
                  <StatusBadge
                    status={
                      entry.status === "completed"
                        ? "verified"
                        : entry.status === "failed"
                        ? "missing"
                        : entry.status === "processing"
                        ? "conflict"
                        : "filled"
                    }
                  />
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  meta,
}: {
  icon: typeof FolderOpen;
  label: string;
  value: number;
  meta: string;
}) {
  return (
    <div
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
      style={{ boxShadow: "var(--shadow-soft)" }}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-[var(--text-secondary)]">{label}</span>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.6} />
        </div>
      </div>
      <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums text-[var(--text-primary)]">{value}</p>
      <p className="mt-1 text-xs text-[var(--text-tertiary)]">{meta}</p>
    </div>
  );
}
