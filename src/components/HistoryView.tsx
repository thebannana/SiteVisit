"use client";

import React, { useMemo, useState } from "react";
import {
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Mic,
  MoreHorizontal,
  Plus,
  Search,
  SlidersHorizontal,
  StickyNote,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { Entry, EntryStatus, EntryType } from "./entriesStore";
import { useI18n } from "./i18n";
import { StatusBadge } from "./StatusBadge";

interface Props {
  entries: Entry[];
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onNewEntry: () => void;
  onOpenEntry: (entry: Entry) => void;
  onDeleteEntry: (id: string) => void;
}

const PAGE_SIZE = 10;

const TYPE_ICON: Record<EntryType, typeof ImageIcon> = {
  image: ImageIcon,
  audio: Mic,
  transcript: FileText,
  notes: StickyNote,
};

function mapStatus(s: EntryStatus) {
  if (s === "completed") return "verified" as const;
  if (s === "failed") return "missing" as const;
  if (s === "processing") return "conflict" as const;
  return "filled" as const;
}

export function HistoryView({
  entries,
  searchQuery,
  onSearchChange,
  onNewEntry,
  onOpenEntry,
  onDeleteEntry,
}: Props) {
  const { t, formatDate, formatRelative } = useI18n();

  const [statusFilter, setStatusFilter] = useState<"all" | EntryStatus>("all");
  const [dateRange, setDateRange] = useState<"all" | "7d" | "30d">("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [mobileMenuEntry, setMobileMenuEntry] = useState<Entry | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Entry | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const now = Date.now();
    return entries.filter((e) => {
      if (statusFilter !== "all" && e.status !== statusFilter) return false;
      if (dateRange === "7d" && now - new Date(e.updatedAt).getTime() > 7 * 86400_000) return false;
      if (dateRange === "30d" && now - new Date(e.updatedAt).getTime() > 30 * 86400_000) return false;
      if (q) {
        const hay = `${e.title} ${e.excerpt} ${e.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, statusFilter, dateRange, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const stats = {
    total: entries.length,
    completed: entries.filter((e) => e.status === "completed").length,
    processing: entries.filter((e) => e.status === "processing" || e.status === "draft").length,
    failed: entries.filter((e) => e.status === "failed").length,
  };

  const filterChips: Array<{ id: "all" | EntryStatus; label: string }> = [
    { id: "all", label: t("filterAll") },
    { id: "draft", label: t("filterDraft") },
    { id: "processing", label: t("filterProcessing") },
    { id: "completed", label: t("filterCompleted") },
    { id: "failed", label: t("filterFailed") },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-[28px]">
            {t("historyTitle")}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{t("historySub")}</p>
        </div>
        <button
          type="button"
          onClick={onNewEntry}
          className="focus-mono inline-flex h-11 items-center gap-2 rounded-xl bg-[var(--accent-bg)] px-4 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] active:scale-[0.98] sm:h-10"
        >
          <Plus className="h-4 w-4" /> {t("newEntry")}
        </button>
      </div>

      {/* 4 Small Stat Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat label={t("filterAll")} value={stats.total} />
        <MiniStat label={t("filterCompleted")} value={stats.completed} />
        <MiniStat label={t("filterProcessing")} value={stats.processing} />
        <MiniStat label={t("filterFailed")} value={stats.failed} />
      </div>

      {/* Filter Bar */}
      <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
        <div className="flex items-center gap-2 sm:hidden">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                onSearchChange(e.target.value);
                setPage(1);
              }}
              placeholder={t("searchPlaceholder")}
              className="focus-mono h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] pl-9 pr-3 text-base text-[var(--text-primary)]"
            />
          </div>
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-sm font-medium text-[var(--text-primary)]"
          >
            <SlidersHorizontal className="h-4 w-4" /> {t("filtersBtn")}
          </button>
        </div>

        <div className={cn("flex-col gap-3 sm:flex sm:flex-row sm:items-center sm:justify-between", filtersOpen ? "flex" : "hidden")}>
          <div className="flex flex-wrap gap-1.5">
            {filterChips.map((chip) => {
              const active = statusFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => {
                    setStatusFilter(chip.id);
                    setPage(1);
                  }}
                  className={cn(
                    "h-9 rounded-full px-3.5 text-xs font-medium transition-colors",
                    active
                      ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative hidden sm:block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-tertiary)]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  onSearchChange(e.target.value);
                  setPage(1);
                }}
                placeholder={t("searchPlaceholder")}
                className="focus-mono h-9 w-52 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] pl-8 pr-3 text-xs text-[var(--text-primary)]"
              />
            </div>
            <select
              value={dateRange}
              onChange={(e) => {
                setDateRange(e.target.value as "all" | "7d" | "30d");
                setPage(1);
              }}
              className="focus-mono h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 text-xs text-[var(--text-primary)] sm:h-9"
            >
              <option value="all">{t("dateFilterAll")}</option>
              <option value="7d">{t("dateFilter7d")}</option>
              <option value="30d">{t("dateFilter30d")}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Entry List or Empty State */}
      {paged.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            <FolderOpen className="h-6 w-6" strokeWidth={1.6} />
          </div>
          <p className="text-base font-semibold text-[var(--text-primary)]">{t("emptyHistoryTitle")}</p>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{t("emptyHistorySub")}</p>
          <button
            type="button"
            onClick={onNewEntry}
            className="mt-5 inline-flex h-11 items-center gap-2 rounded-xl bg-[var(--accent-bg)] px-5 text-sm font-medium text-[var(--accent-fg)] sm:h-10"
          >
            <Plus className="h-4 w-4" /> {t("addFirstEntry")}
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {paged.map((entry) => {
            const Icon = TYPE_ICON[entry.type];
            return (
              <article
                key={entry.id}
                className="flex flex-col gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-all hover:border-[var(--border-strong)] hover:shadow-sm sm:flex-row sm:items-center sm:justify-between"
                style={{ boxShadow: "var(--shadow-soft)" }}
              >
                <div className="flex min-w-0 items-start gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-primary)]">
                    <Icon className="h-[18px] w-[18px]" strokeWidth={1.6} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium uppercase text-[var(--text-secondary)]">
                        {entry.type}
                      </span>
                      <StatusBadge status={mapStatus(entry.status)} />
                    </div>
                    <h3 className="mt-1.5 truncate text-sm font-semibold text-[var(--text-primary)]">{entry.title}</h3>
                    <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">{entry.excerpt}</p>
                    <p className="mt-1.5 text-[11px] text-[var(--text-tertiary)]">
                      {formatRelative(entry.updatedAt)} · {formatDate(entry.updatedAt)} · {entry.owner}
                    </p>
                    {entry.status === "processing" && (
                      <div className="mt-2 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-[var(--border-subtle)]">
                        <div className="h-full rounded-full bg-[var(--accent-bg)]" style={{ width: `${entry.progress}%` }} />
                      </div>
                    )}
                  </div>
                </div>

                {/* Desktop actions */}
                <div className="hidden shrink-0 items-center gap-2 sm:flex">
                  <button
                    type="button"
                    onClick={() => onOpenEntry(entry)}
                    className="focus-mono h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  >
                    {t("openBtn")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(entry)}
                    aria-label={t("deleteBtn")}
                    className="focus-mono flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {/* Mobile overflow trigger */}
                <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 sm:hidden">
                  <button
                    type="button"
                    onClick={() => onOpenEntry(entry)}
                    className="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-primary)]"
                  >
                    {t("openBtn")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileMenuEntry(entry)}
                    aria-label="More actions"
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                  >
                    <MoreHorizontal className="h-5 w-5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2 text-xs text-[var(--text-secondary)]">
          <span>
            {t("pageLabel")} {safePage} / {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 font-medium disabled:opacity-40"
            >
              {t("prevPage")}
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 font-medium disabled:opacity-40"
            >
              {t("nextPage")}
            </button>
          </div>
        </div>
      )}

      {/* Mobile overflow action sheet */}
      {mobileMenuEntry && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/50 backdrop-blur-xs sm:hidden"
          role="dialog"
          aria-modal="true"
          onClick={() => setMobileMenuEntry(null)}
        >
          <div
            className="w-full rounded-t-3xl border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--border-strong)]" />
            <p className="mb-3 truncate text-sm font-semibold">{mobileMenuEntry.title}</p>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  const target = mobileMenuEntry;
                  setMobileMenuEntry(null);
                  onOpenEntry(target);
                }}
                className="h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm font-medium"
              >
                {t("openBtn")}
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = mobileMenuEntry;
                  setMobileMenuEntry(null);
                  setConfirmDelete(target);
                }}
                className="h-11 w-full rounded-xl text-sm font-medium"
                style={{ backgroundColor: "var(--status-danger-bg)", color: "var(--status-danger-fg)" }}
              >
                {t("deleteBtn")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Sheet / Dialog */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setConfirmDelete(null)}
        >
          <div
            className="w-full rounded-t-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl sm:max-w-sm sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--border-strong)] sm:hidden" />
            <h3 className="text-base font-semibold text-[var(--text-primary)]">{t("confirmDeleteTitle")}</h3>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">{t("confirmDeleteBody")}</p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="h-11 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm font-medium sm:h-10"
              >
                {t("cancel")}
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteEntry(confirmDelete.id);
                  setConfirmDelete(null);
                }}
                className="h-11 flex-1 rounded-xl text-sm font-medium sm:h-10"
                style={{ backgroundColor: "var(--status-danger-bg)", color: "var(--status-danger-fg)" }}
              >
                {t("deleteBtn")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
      <p className="text-xs text-[var(--text-secondary)]">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text-primary)]">{value}</p>
    </div>
  );
}
