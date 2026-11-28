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
  Mic,
  MousePointerClick,
  Phone,
  Quote,
  Scale,
  Send,
  X,
} from "lucide-react";
import type { ChecklistItem } from "@/types/checklist.types";
import type { CopilotRunResult, EvidenceRef, FilledItemResult, PlannerFlag } from "@/types/copilot";
import type { MessageKey } from "@/i18n/dictionary";
import { cn } from "@/lib/utils";
import { StatusBadge, ConfidenceBar } from "./StatusBadge";
import { describeValue, formatTime } from "./checklistLogic";
import { PHOTO_DRAG_TYPE } from "./ChecklistRenderer";
import { normalizePhone, postJson } from "./api";
import { useI18n } from "./i18n";

// ---------------------------------------------------------------------------------------------
// Planner red flags

const LEVEL = {
  high: { cls: "bg-bad-bg text-bad", Icon: AlertOctagon, label: "flags.level.high" },
  medium: { cls: "bg-warn-bg text-warn", Icon: AlertTriangle, label: "flags.level.medium" },
  low: { cls: "bg-tag-bg text-tag", Icon: Info, label: "flags.level.low" },
} as const satisfies Record<PlannerFlag["level"], { cls: string; Icon: typeof Info; label: MessageKey }>;

const CATEGORY_LABEL: Record<PlannerFlag["category"], MessageKey> = {
  meter_cabinet: "category.meter_cabinet",
  asbestos: "category.asbestos",
  dimensions: "category.dimensions",
  heating: "category.heating",
  grid_rules: "category.grid_rules",
};

export function RedFlagsBanner({ flags, onOpenPhoto }: { flags: PlannerFlag[]; onOpenPhoto: (url: string) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<string | null>(flags[0]?.id ?? null);
  const sorted = [...flags].sort((a, b) => ["high", "medium", "low"].indexOf(a.level) - ["high", "medium", "low"].indexOf(b.level));

  if (!flags.length) {
    return (
      <div className="flex items-center gap-2 rounded-2xl bg-ok-bg px-3.5 py-3 text-sm text-ok">
        <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.8} /> {t("flags.none")}
      </div>
    );
  }

  return (
    <section>
      <h2 className="mb-2 flex items-center justify-between gap-2">
        <span className="eyebrow">{t("flags.title")}</span>
        <span className="rounded-full bg-bad-bg px-2 py-0.5 text-[10px] font-medium text-bad">
          {t("flags.count", { high: flags.filter((f) => f.level === "high").length, total: flags.length })}
        </span>
      </h2>
      <div className="card divide-y divide-line overflow-hidden">
        {sorted.map((f) => {
          const L = LEVEL[f.level];
          const isOpen = open === f.id;
          return (
            <div key={f.id}>
              <button type="button" onClick={() => setOpen(isOpen ? null : f.id)} aria-expanded={isOpen} className="flex w-full items-start gap-3 p-3.5 text-left transition hover:bg-subtle">
                <span className={cn("mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg", L.cls)}>
                  <L.Icon className="h-4 w-4" strokeWidth={1.8} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="mb-0.5 flex flex-wrap items-center gap-1.5">
                    <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-semibold", L.cls)}>{t(L.label)}</span>
                    <span className="text-[11px] text-fg-3">{t(CATEGORY_LABEL[f.category])}</span>
                  </div>
                  <p className="text-sm font-medium break-words">{f.title}</p>
                </div>
                <ChevronDown className={cn("mt-1 h-4 w-4 shrink-0 text-fg-3 transition-transform", isOpen && "rotate-180")} strokeWidth={1.8} />
              </button>
              {isOpen && (
                <div className="space-y-2.5 px-3.5 pb-3.5">
                  <p className="text-xs break-words text-fg-2">{f.description}</p>
                  {f.evidence.length > 0 && <EvidenceList evidence={f.evidence} compact onOpenPhoto={onOpenPhoto} />}
                  {f.regulationCheck && (
                    <div className="rounded-xl bg-subtle p-3">
                      <p className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-fg-3 uppercase">
                        <Scale className="h-3 w-3" strokeWidth={1.8} /> {t("flags.regulation")}
                      </p>
                      <p className="text-xs break-words text-fg-2">{f.regulationCheck.summary}</p>
                      <a
                        href={f.regulationCheck.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-fg underline decoration-line-strong underline-offset-2 hover:decoration-fg"
                      >
                        {f.regulationCheck.sourceTitle} <ExternalLink className="h-3 w-3 shrink-0" strokeWidth={1.8} />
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
  const { t } = useI18n();
  const photos = evidence.filter((e): e is Extract<EvidenceRef, { type: "photo" }> => e.type === "photo");
  const quotes = evidence.filter((e) => e.type !== "photo");
  return (
    <div className="space-y-2">
      {photos.length > 0 && (
        <div className={cn("grid gap-1.5", compact ? "grid-cols-3" : "grid-cols-2")}>
          {photos.map((ph, i) => (
            <PhotoTile key={ph.fileUrl + i} url={ph.fileUrl} caption={ph.caption} issues={ph.qualityIssues} compact={compact} onOpen={onOpenPhoto} />
          ))}
        </div>
      )}
      {quotes.map((q, i) =>
        q.type === "transcript" ? (
          <blockquote key={i} className="rounded-xl border border-line bg-surface p-2.5 text-xs">
            <div className="mb-1 flex items-center gap-1.5 text-[10px]">
              <span className={cn("rounded-full px-1.5 py-0.5 font-medium", q.speakerRole === "Consultant" ? "bg-btn text-btn-fg" : "bg-tag-bg text-tag")}>
                {q.speakerRole === "Consultant" ? t("role.Consultant") : q.speakerRole === "Homeowner" ? t("role.Homeowner") : q.speakerRole}
              </span>
              <span className="truncate text-fg-3">{q.speaker}</span>
              <span className="ml-auto font-mono tabular-nums text-fg-3">{formatTime(q.timeSeconds)}</span>
            </div>
            <p className="break-words text-fg">
              <Quote className="mr-1 inline h-3 w-3 -translate-y-0.5 text-fg-3" strokeWidth={1.8} />
              {q.quote}
            </p>
          </blockquote>
        ) : q.type === "voice_note" ? (
          <blockquote key={i} className="rounded-xl border border-line bg-surface p-2.5 text-xs">
            <div className="mb-1 flex items-center gap-1.5 text-[10px]">
              <span className="inline-flex items-center gap-1 rounded-full bg-tag-bg px-1.5 py-0.5 font-medium text-tag">
                <Mic className="h-2.5 w-2.5" strokeWidth={2} /> {t("evidence.voiceNote")}
              </span>
              <span className="ml-auto font-mono text-fg-3">{q.timestamp}</span>
            </div>
            <p className="break-words text-fg">{q.quote}</p>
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
  const { t } = useI18n();
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(PHOTO_DRAG_TYPE, url);
        e.dataTransfer.effectAllowed = "copy";
      }}
      onClick={() => onOpen(url)}
      className="group min-w-0 overflow-hidden rounded-xl border border-line bg-surface text-left transition hover:border-fg"
      title={t("photo.hint")}
    >
      <div className={cn("relative w-full bg-subtle", compact ? "h-14" : "h-24")}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={caption} className="h-full w-full object-cover" />
        <span
          className={cn(
            "absolute top-1 left-1 max-w-[calc(100%-0.5rem)] truncate rounded-full px-1.5 py-0.5 text-[9px] font-semibold backdrop-blur",
            issues?.length ? "bg-amber-300/90 text-amber-950" : "bg-black/60 text-white",
          )}
        >
          {issues?.length ? issues.join(", ").replace(/_/g, " ") : t("photo.good")}
        </span>
      </div>
      {!compact && <p className="line-clamp-2 px-2 py-1.5 text-[10px] text-fg-2">{caption}</p>}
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
  const { t } = useI18n();
  if (!p.item || !p.result) {
    return (
      <section>
        <h2 className="eyebrow mb-2">{t("inspector.title")}</h2>
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-line-strong bg-surface p-5 text-center text-xs text-fg-2">
          <span className="icon-tile mb-2">
            <MousePointerClick className="h-5 w-5" strokeWidth={1.6} />
          </span>
          {t("inspector.empty")}
        </div>
        {p.attentionItems.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-xs font-medium text-fg-2">{t("inspector.attention", { n: p.attentionItems.length })}</p>
            <ul className="card divide-y divide-line overflow-hidden">
              {p.attentionItems.slice(0, 12).map(({ item, result }) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => p.onSelectItem(item.id)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs transition hover:bg-subtle"
                  >
                    <span className="min-w-0 truncate">{item.title}</span>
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
    <section>
      <h2 className="eyebrow mb-2">{t("inspector.title")}</h2>
      <div className="card space-y-3 p-3.5">
        <div>
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 text-sm font-semibold break-words">{title}</p>
            <StatusBadge status={result.status} />
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-xs text-fg">
              <span className="text-fg-3">{t("inspector.value")}</span> {describeValue(item, result)}
            </span>
            <ConfidenceBar value={result.confidence} />
          </div>
        </div>
        {result.conflictNote && (
          <p className="flex items-start gap-1.5 rounded-lg bg-warn-bg px-2.5 py-2 text-xs text-warn">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} /> <span className="min-w-0 break-words">{result.conflictNote}</span>
          </p>
        )}

        {result.status === "missing" && (
          <HomeownerSms
            itemId={item.id}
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
          <p className="text-xs text-fg-3 italic">{t("inspector.noEvidence")}</p>
        )}
      </div>
      {p.run && p.run.unassignedPhotos.length > 0 && <UnassignedTray run={p.run} onOpenPhoto={p.onOpenPhoto} />}
    </section>
  );
}

function UnassignedTray({ run, onOpenPhoto }: { run: CopilotRunResult; onOpenPhoto: (url: string) => void }) {
  const { t } = useI18n();
  return (
    <div className="mt-4">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-fg-2">
        <Camera className="h-3.5 w-3.5" strokeWidth={1.6} /> {t("inspector.unassigned")}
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
  runId,
  defaultMessage,
  phone,
  onPhone,
  sent,
  onSent,
}: {
  itemId: string;
  runId?: string;
  defaultMessage: string;
  phone: string;
  onPhone: (p: string) => void;
  sent?: { at: string; demo: boolean };
  onSent: (demo: boolean) => void;
}) {
  const { t, formatTimeOfDay } = useI18n();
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
    if (!to) return setError(t("sms.invalidPhone"));
    if (!message.trim()) return setError(t("sms.empty"));
    setBusy(true);
    setError(null);
    const r = await postJson<{ messageId?: string }>("/api/integrations/sms", { phone: to, missingItems: [message.trim().slice(0, 200)], visitId: runId });
    setBusy(false);
    if (r.kind === "ok") onSent(false);
    else if (r.kind === "unavailable") setError(t("sms.unavailable"));
    else setError(r.message);
  };

  if (sent) {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-ok-bg px-3 py-2.5 text-xs text-ok">
        <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.8} />
        {sent.demo ? t("sms.notSent") : t("sms.sent")} · {formatTimeOfDay(sent.at)}
      </div>
    );
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn-primary h-10 w-full text-xs sm:h-9">
        <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.8} /> {t("sms.request")}
      </button>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      className="space-y-2 rounded-xl bg-subtle p-3"
    >
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold">{t("sms.title")}</p>
        <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-1 text-fg-3 transition hover:bg-surface hover:text-fg" aria-label={t("common.cancel")}>
          <X className="h-3.5 w-3.5" strokeWidth={1.8} />
        </button>
      </div>
      <div className="flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-3 transition focus-within:border-fg focus-within:ring-2 focus-within:ring-ring sm:h-9">
        <Phone className="h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.6} />
        <input type="tel" value={phone} onChange={(e) => onPhone(e.target.value)} placeholder={t("sms.placeholder")} className="w-full bg-transparent text-base outline-none placeholder:text-fg-3 sm:text-xs" />
      </div>
      <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} className="field resize-y py-2 sm:text-xs" />
      <div className="flex items-center justify-between">
        <span className="text-[10px] tabular-nums text-fg-3">{t("sms.chars", { n: message.length })}</span>
        <button type="submit" disabled={busy} className="btn-primary h-9 px-3 text-xs">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" strokeWidth={1.8} />} {t("sms.send")}
        </button>
      </div>
      <div aria-live="polite">{error && <p className="text-[11px] text-bad">{error}</p>}</div>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------

export function PhotoLightbox({ url, onClose }: { url: string; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm sm:p-6" onClick={onClose} role="dialog" aria-modal="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={t("lightbox.alt")} className="max-h-full max-w-full rounded-2xl shadow-2xl" />
      <button type="button" onClick={onClose} className="absolute top-4 right-4 rounded-full bg-white/10 p-2 text-white transition hover:bg-white/20" aria-label={t("common.close")}>
        <X className="h-5 w-5" strokeWidth={1.8} />
      </button>
    </div>
  );
}
