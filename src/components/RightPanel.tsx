"use client";

import { useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Info,
  Loader2,
  MessageSquare,
  MousePointerClick,
  Phone,
  Quote,
  Scale,
  Send,
  X,
} from "lucide-react";
import type { ChecklistItem } from "@/types/checklist.types";
import type { CopilotRunResult, EvidenceRef, FilledItemResult, PlannerFlag } from "@/types/copilot";
import { cn } from "@/lib/utils";
import { StatusBadge, ConfidenceBar } from "./StatusBadge";
import { describeValue, formatTime } from "./checklistLogic";
import { PHOTO_DRAG_TYPE } from "./ChecklistRenderer";
import { normalizePhone, postJson } from "./api";

// ---------------------------------------------------------------------------------------------
// Planner red flags

const LEVEL = {
  high: { bg: "var(--status-danger-bg)", fg: "var(--status-danger-fg)", Icon: AlertOctagon, label: "High" },
  medium: { bg: "var(--status-warning-bg)", fg: "var(--status-warning-fg)", Icon: AlertTriangle, label: "Medium" },
  low: { bg: "var(--status-neutral-bg)", fg: "var(--status-neutral-fg)", Icon: Info, label: "Low" },
} as const;

const CATEGORY_LABEL: Record<PlannerFlag["category"], string> = {
  meter_cabinet: "Meter cabinet",
  asbestos: "Asbestos",
  dimensions: "Dimensions",
  heating: "Heating",
  grid_rules: "Grid rules",
};

export function RedFlagsBanner({ flags, onOpenPhoto }: { flags: PlannerFlag[]; onOpenPhoto: (url: string) => void }) {
  const [open, setOpen] = useState<string | null>(flags[0]?.id ?? null);
  const sorted = [...flags].sort(
    (a, b) => ["high", "medium", "low"].indexOf(a.level) - ["high", "medium", "low"].indexOf(b.level),
  );

  if (!flags.length) {
    return (
      <div
        className="flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] px-4 py-3 text-xs font-medium"
        style={{ backgroundColor: "var(--status-success-bg)", color: "var(--status-success-fg)" }}
      >
        <CheckCircle2 className="h-4 w-4 shrink-0" /> No planner red flags for this visit.
      </div>
    );
  }

  return (
    <section
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
      style={{ boxShadow: "var(--shadow-soft)" }}
    >
      <h2 className="mb-3 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
        <span>Planner red flags</span>
        <span
          className="rounded-full px-2.5 py-0.5 text-[11px] font-medium normal-case"
          style={{ backgroundColor: "var(--status-danger-bg)", color: "var(--status-danger-fg)" }}
        >
          {flags.filter((f) => f.level === "high").length} high · {flags.length} total
        </span>
      </h2>
      <div className="space-y-2">
        {sorted.map((f) => {
          const L = LEVEL[f.level];
          const isOpen = open === f.id;
          return (
            <div key={f.id} className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : f.id)}
                className="flex w-full items-start gap-2.5 p-3 text-left"
              >
                <L.Icon className="mt-0.5 h-4 w-4 shrink-0" style={{ color: L.fg }} />
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex items-center gap-1.5">
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase"
                      style={{ backgroundColor: L.bg, color: L.fg }}
                    >
                      {L.label}
                    </span>
                    <span className="text-[10px] font-medium uppercase text-[var(--text-secondary)]">
                      {CATEGORY_LABEL[f.category]}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[var(--text-primary)]">{f.title}</p>
                </div>
                <ChevronDown
                  className={cn(
                    "mt-0.5 h-4 w-4 shrink-0 text-[var(--text-tertiary)] transition-transform",
                    isOpen && "rotate-180",
                  )}
                />
              </button>
              {isOpen && (
                <div className="space-y-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                  <p className="text-xs text-[var(--text-secondary)]">{f.description}</p>
                  {f.evidence.length > 0 && <EvidenceList evidence={f.evidence} compact onOpenPhoto={onOpenPhoto} />}
                  {f.regulationCheck && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
                      <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase text-[var(--text-secondary)]">
                        <Scale className="h-3 w-3" /> Regulation check · Tavily
                      </p>
                      <p className="text-xs text-[var(--text-primary)]">{f.regulationCheck.summary}</p>
                      <a
                        href={f.regulationCheck.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-primary)] underline underline-offset-2"
                      >
                        {f.regulationCheck.sourceTitle} <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Evidence list

export function EvidenceList({
  evidence,
  compact,
  onOpenPhoto,
}: {
  evidence: EvidenceRef[];
  compact?: boolean;
  onOpenPhoto: (url: string) => void;
}) {
  const photos = evidence.filter((e): e is Extract<EvidenceRef, { type: "photo" }> => e.type === "photo");
  const quotes = evidence.filter((e) => e.type !== "photo");
  return (
    <div className="space-y-2">
      {photos.length > 0 && (
        <div className={cn("grid gap-1.5", compact ? "grid-cols-3" : "grid-cols-2")}>
          {photos.map((ph, i) => (
            <PhotoTile
              key={ph.fileUrl + i}
              url={ph.fileUrl}
              caption={ph.caption}
              issues={ph.qualityIssues}
              compact={compact}
              onOpen={onOpenPhoto}
            />
          ))}
        </div>
      )}
      {quotes.map((q, i) =>
        q.type === "transcript" ? (
          <blockquote
            key={i}
            className="rounded-xl border border-[var(--border-subtle)] border-l-2 bg-[var(--bg-subtle)] p-2.5 text-xs"
            style={{ borderLeftColor: "var(--accent-bg)" }}
          >
            <div className="mb-1 flex items-center gap-1.5 text-[10px]">
              <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 font-semibold text-[var(--text-primary)]">
                {q.speakerRole}
              </span>
              <span className="text-[var(--text-tertiary)]">{q.speaker}</span>
              <span className="ml-auto font-mono tabular-nums text-[var(--text-secondary)]">
                {formatTime(q.timeSeconds)}
              </span>
            </div>
            <p className="text-[var(--text-primary)]">
              <Quote className="mr-1 inline h-3 w-3 -translate-y-0.5 text-[var(--text-tertiary)]" />
              {q.quote}
            </p>
          </blockquote>
        ) : q.type === "voice_note" ? (
          <blockquote
            key={i}
            className="rounded-xl border border-[var(--border-subtle)] border-l-2 bg-[var(--bg-subtle)] p-2.5 text-xs"
            style={{ borderLeftColor: "var(--accent-bg)" }}
          >
            <div className="mb-1 flex items-center gap-1.5 text-[10px]">
              <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 font-semibold text-[var(--text-primary)]">
                Voice note
              </span>
              <span className="ml-auto font-mono text-[var(--text-secondary)]">{q.timestamp}</span>
            </div>
            <p className="text-[var(--text-primary)]">{q.quote}</p>
          </blockquote>
        ) : null,
      )}
    </div>
  );
}

function PhotoTile({
  url,
  caption,
  issues,
  compact,
  onOpen,
}: {
  url: string;
  caption: string;
  issues?: string[];
  compact?: boolean;
  onOpen: (url: string) => void;
}) {
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(PHOTO_DRAG_TYPE, url);
        e.dataTransfer.effectAllowed = "copy";
      }}
      onClick={() => onOpen(url)}
      className="group overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-left hover:border-[var(--border-strong)]"
      title="Click to enlarge · drag into an image slot"
    >
      <div className={cn("relative w-full bg-[var(--bg-subtle)]", compact ? "h-14" : "h-24")}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={caption} className="h-full w-full object-cover" />
        <span
          className="absolute left-1 top-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase"
          style={
            issues?.length
              ? { backgroundColor: "var(--status-warning-bg)", color: "var(--status-warning-fg)" }
              : { backgroundColor: "var(--status-success-bg)", color: "var(--status-success-fg)" }
          }
        >
          {issues?.length ? issues.join(", ").replace(/_/g, " ") : "good"}
        </span>
      </div>
      {!compact && <p className="line-clamp-2 px-2 py-1 text-[10px] text-[var(--text-secondary)]">{caption}</p>}
    </button>
  );
}

// ---------------------------------------------------------------------------------------------
// Evidence inspector

type InspectorProps = {
  item: ChecklistItem | null;
  result: FilledItemResult | undefined;
  run: CopilotRunResult | null;
  attentionItems: { item: ChecklistItem; result: FilledItemResult }[];
  onSelectItem: (id: string) => void;
  onOpenPhoto: (url: string) => void;
  homeownerPhone: string;
  onHomeownerPhone: (p: string) => void;
  smsSent: Record<string, { at: string; demo: boolean }>;
  onSmsSent: (itemId: string, demo: boolean) => void;
};

export function EvidenceInspector(p: InspectorProps) {
  if (!p.item || !p.result) {
    return (
      <section
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
        style={{ boxShadow: "var(--shadow-soft)" }}
      >
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Evidence inspector
        </h2>
        <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 text-center text-xs text-[var(--text-secondary)]">
          <MousePointerClick className="mx-auto mb-1.5 h-5 w-5 text-[var(--text-tertiary)]" />
          Select a checklist item to inspect linked photos and transcript quotes.
        </div>
        {p.attentionItems.length > 0 && (
          <div className="mt-3">
            <p className="mb-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
              Needs attention ({p.attentionItems.length})
            </p>
            <ul className="space-y-1">
              {p.attentionItems.slice(0, 10).map(({ item, result }) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => p.onSelectItem(item.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-left text-xs hover:bg-[var(--bg-subtle)]"
                  >
                    <span className="truncate text-[var(--text-primary)]">{item.title}</span>
                    <StatusBadge status={result.status} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {p.run && p.run.unassignedPhotos.length > 0 && <UnassignedTray run={p.run} onOpenPhoto={p.onOpenPhoto} />}
      </section>
    );
  }

  const { item, result } = p;
  const title = item.title;

  return (
    <section
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
      style={{ boxShadow: "var(--shadow-soft)" }}
    >
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
        Evidence inspector
      </h2>
      <div className="space-y-3">
        <div>
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-semibold text-[var(--text-primary)]">{title}</p>
            <StatusBadge status={result.status} />
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span className="truncate text-xs text-[var(--text-secondary)]">
              <span className="text-[var(--text-tertiary)]">Value:</span> {describeValue(item, result)}
            </span>
            <ConfidenceBar value={result.confidence} />
          </div>
        </div>
        {result.conflictNote && (
          <p
            className="rounded-xl px-3 py-2 text-xs font-medium"
            style={{ backgroundColor: "var(--status-warning-bg)", color: "var(--status-warning-fg)" }}
          >
            ⚠ {result.conflictNote}
          </p>
        )}

        {result.status === "missing" && (
          <HomeownerSms
            itemId={item.id}
            itemTitle={title}
            runId={p.run?.runId}
            defaultMessage={result.missingPrompt ?? `Could you send us: ${title}?`}
            phone={p.homeownerPhone}
            onPhone={p.onHomeownerPhone}
            sent={p.smsSent[item.id]}
            onSent={(demo) => p.onSmsSent(item.id, demo)}
          />
        )}

        {result.evidence.length ? (
          <EvidenceList evidence={result.evidence} onOpenPhoto={p.onOpenPhoto} />
        ) : (
          <p className="text-xs italic text-[var(--text-tertiary)]">
            No evidence linked — nothing in photos or transcript supports a value.
          </p>
        )}
      </div>
      {p.run && p.run.unassignedPhotos.length > 0 && <UnassignedTray run={p.run} onOpenPhoto={p.onOpenPhoto} />}
    </section>
  );
}

function UnassignedTray({ run, onOpenPhoto }: { run: CopilotRunResult; onOpenPhoto: (url: string) => void }) {
  return (
    <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
      <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
        <Camera className="h-3.5 w-3.5" /> Unassigned photos · drag into a slot
      </p>
      <div className="grid grid-cols-3 gap-1.5">
        {run.unassignedPhotos.map((ph) => (
          <PhotoTile key={ph.fileUrl} url={ph.fileUrl} caption={ph.caption} compact onOpen={onOpenPhoto} />
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Request from homeowner (Vonage SMS)

function HomeownerSms({
  itemTitle,
  runId,
  defaultMessage,
  phone,
  onPhone,
  sent,
  onSent,
}: {
  itemId: string;
  itemTitle: string;
  runId?: string;
  defaultMessage: string;
  phone: string;
  onPhone: (p: string) => void;
  sent?: { at: string; demo: boolean };
  onSent: (demo: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState(defaultMessage);
  const [lastDefault, setLastDefault] = useState(defaultMessage);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (defaultMessage !== lastDefault) {
    setLastDefault(defaultMessage);
    setMessage(defaultMessage);
    setOpen(false);
    setError(null);
  }

  const send = async () => {
    const to = normalizePhone(phone);
    if (!to) return setError("Enter the homeowner's number in international format, e.g. +49 170 1234567.");
    if (!message.trim()) return setError("Message is empty.");
    setBusy(true);
    setError(null);
    const r = await postJson<{ sent?: boolean; messageId?: string }>("/api/integrations/sms", {
      phone: to,
      missingItems: [message.trim() || itemTitle],
      visitId: runId,
    });
    setBusy(false);
    if (r.kind === "ok") onSent((r.data.messageId ?? "").startsWith("demo-"));
    else if (r.kind === "unavailable") onSent(true);
    else setError(r.message);
  };

  if (sent) {
    return (
      <div
        className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium"
        style={{ backgroundColor: "var(--status-success-bg)", color: "var(--status-success-fg)" }}
      >
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        {sent.demo ? "Queued (demo mode)" : "SMS sent to homeowner"} ·{" "}
        {new Date(sent.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="focus-mono flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-bg)] text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
      >
        <MessageSquare className="h-3.5 w-3.5" /> Request from Homeowner
      </button>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3"
    >
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold text-[var(--text-primary)]">Request via SMS (Vonage)</p>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          aria-label="Cancel"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="relative flex items-center">
        <Phone className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-tertiary)]" />
        <input
          type="tel"
          value={phone}
          onChange={(e) => onPhone(e.target.value)}
          placeholder="+49 170 1234567"
          className="focus-mono h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-xs text-[var(--text-primary)]"
        />
      </div>
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        rows={3}
        className="focus-mono w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-xs text-[var(--text-primary)]"
      />
      <div className="flex items-center justify-between">
        <span className="text-[10px] text-[var(--text-tertiary)]">{message.length} chars</span>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--accent-bg)] px-3.5 text-xs font-medium text-[var(--accent-fg)] disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Send SMS
        </button>
      </div>
      {error && (
        <p className="text-[11px] font-medium" style={{ color: "var(--status-danger-fg)" }}>
          {error}
        </p>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------------------------------

export function PhotoLightbox({ url, onClose }: { url: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6" onClick={onClose}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="Evidence photo" className="max-h-full max-w-full rounded-2xl shadow-2xl" />
      <button
        type="button"
        onClick={onClose}
        className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
        aria-label="Close"
      >
        <X className="h-5 w-5" />
      </button>
    </div>
  );
}
