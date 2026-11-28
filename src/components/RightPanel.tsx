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
  high: { cls: "border-rose-300 bg-rose-50", chip: "bg-rose-600 text-white", Icon: AlertOctagon, label: "High" },
  medium: { cls: "border-amber-300 bg-amber-50", chip: "bg-amber-500 text-white", Icon: AlertTriangle, label: "Medium" },
  low: { cls: "border-sky-200 bg-sky-50", chip: "bg-sky-600 text-white", Icon: Info, label: "Low" },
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
  const sorted = [...flags].sort((a, b) => ["high", "medium", "low"].indexOf(a.level) - ["high", "medium", "low"].indexOf(b.level));

  if (!flags.length) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
        <CheckCircle2 className="h-4 w-4" /> No planner red flags for this visit.
      </div>
    );
  }

  return (
    <section>
      <h2 className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        <span>Planner red flags</span>
        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] text-rose-700">
          {flags.filter((f) => f.level === "high").length} high · {flags.length} total
        </span>
      </h2>
      <div className="space-y-2">
        {sorted.map((f) => {
          const L = LEVEL[f.level];
          const isOpen = open === f.id;
          return (
            <div key={f.id} className={cn("rounded-xl border", L.cls)}>
              <button type="button" onClick={() => setOpen(isOpen ? null : f.id)} className="flex w-full items-start gap-2 p-2.5 text-left">
                <L.Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-700" />
                <div className="min-w-0 flex-1">
                  <div className="mb-0.5 flex items-center gap-1.5">
                    <span className={cn("rounded px-1.5 py-0.5 text-[9px] font-bold uppercase", L.chip)}>{L.label}</span>
                    <span className="text-[10px] font-medium uppercase text-slate-500">{CATEGORY_LABEL[f.category]}</span>
                  </div>
                  <p className="text-xs font-semibold text-slate-900">{f.title}</p>
                </div>
                <ChevronDown className={cn("mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition-transform", isOpen && "rotate-180")} />
              </button>
              {isOpen && (
                <div className="space-y-2 px-2.5 pb-2.5">
                  <p className="text-xs text-slate-700">{f.description}</p>
                  {f.evidence.length > 0 && <EvidenceList evidence={f.evidence} compact onOpenPhoto={onOpenPhoto} />}
                  {f.regulationCheck && (
                    <div className="rounded-lg bg-white/80 p-2 ring-1 ring-slate-200">
                      <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase text-slate-500">
                        <Scale className="h-3 w-3" /> Regulation check · Tavily
                      </p>
                      <p className="text-xs text-slate-700">{f.regulationCheck.summary}</p>
                      <a
                        href={f.regulationCheck.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 hover:underline"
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
            <PhotoTile key={ph.fileUrl + i} url={ph.fileUrl} caption={ph.caption} issues={ph.qualityIssues} compact={compact} onOpen={onOpenPhoto} />
          ))}
        </div>
      )}
      {quotes.map((q, i) =>
        q.type === "transcript" ? (
          <blockquote key={i} className="rounded-lg border-l-4 bg-white p-2 text-xs shadow-sm" style={{ borderColor: q.speakerRole === "Consultant" ? "#0284c7" : "#d97706" }}>
            <div className="mb-0.5 flex items-center gap-1.5 text-[10px]">
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 font-semibold",
                  q.speakerRole === "Consultant" ? "bg-sky-100 text-sky-800" : "bg-amber-100 text-amber-800",
                )}
              >
                {q.speakerRole}
              </span>
              <span className="text-slate-400">{q.speaker}</span>
              <span className="ml-auto font-mono tabular-nums text-slate-500">{formatTime(q.timeSeconds)}</span>
            </div>
            <p className="text-slate-700">
              <Quote className="mr-1 inline h-3 w-3 -translate-y-0.5 text-slate-300" />
              {q.quote}
            </p>
          </blockquote>
        ) : q.type === "voice_note" ? (
          <blockquote key={i} className="rounded-lg border-l-4 border-violet-400 bg-white p-2 text-xs shadow-sm">
            <div className="mb-0.5 flex items-center gap-1.5 text-[10px]">
              <span className="rounded bg-violet-100 px-1.5 py-0.5 font-semibold text-violet-800">Voice note</span>
              <span className="ml-auto font-mono text-slate-500">{q.timestamp}</span>
            </div>
            <p className="text-slate-700">{q.quote}</p>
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
      className="group overflow-hidden rounded-lg bg-white text-left ring-1 ring-slate-200 hover:ring-sky-400"
      title="Click to enlarge · drag into an image slot"
    >
      <div className={cn("relative w-full bg-slate-100", compact ? "h-14" : "h-24")}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={caption} className="h-full w-full object-cover" />
        <span
          className={cn(
            "absolute left-1 top-1 rounded px-1 py-0.5 text-[9px] font-bold uppercase",
            issues?.length ? "bg-amber-400 text-amber-950" : "bg-emerald-500 text-white",
          )}
        >
          {issues?.length ? issues.join(", ").replace(/_/g, " ") : "good"}
        </span>
      </div>
      {!compact && <p className="line-clamp-2 px-1.5 py-1 text-[10px] text-slate-600">{caption}</p>}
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
      <section>
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Evidence inspector</h2>
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center text-xs text-slate-500">
          <MousePointerClick className="mx-auto mb-1 h-5 w-5 text-slate-300" />
          Select a checklist item to see its linked photos and transcript quotes.
        </div>
        {p.attentionItems.length > 0 && (
          <div className="mt-3">
            <p className="mb-1.5 text-[11px] font-semibold text-slate-600">Needs attention ({p.attentionItems.length})</p>
            <ul className="space-y-1">
              {p.attentionItems.slice(0, 12).map(({ item, result }) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => p.onSelectItem(item.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-md bg-white px-2 py-1.5 text-left text-xs ring-1 ring-slate-200 hover:ring-sky-300"
                  >
                    <span className="truncate text-slate-700">{item.title}</span>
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
      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Evidence inspector</h2>
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <div>
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-semibold text-slate-900">{title}</p>
            <StatusBadge status={result.status} />
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="truncate text-xs text-slate-600">
              <span className="text-slate-400">Value:</span> {describeValue(item, result)}
            </span>
            <ConfidenceBar value={result.confidence} />
          </div>
        </div>
        {result.conflictNote && <p className="rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-900 ring-1 ring-amber-200">⚠ {result.conflictNote}</p>}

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
          <p className="text-xs italic text-slate-400">No evidence linked — nothing in photos or transcript supports a value.</p>
        )}
      </div>
      {p.run && p.run.unassignedPhotos.length > 0 && <UnassignedTray run={p.run} onOpenPhoto={p.onOpenPhoto} />}
    </section>
  );
}

function UnassignedTray({ run, onOpenPhoto }: { run: CopilotRunResult; onOpenPhoto: (url: string) => void }) {
  return (
    <div className="mt-3">
      <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-slate-600">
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
  itemId,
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
    const r = await postJson<{ messageId?: string }>("/api/integrations/sms", { phone: to, missingItems: [message.trim().slice(0, 200)], visitId: runId });
    setBusy(false);
    if (r.kind === "ok") onSent(false);
    else if (r.kind === "unavailable") setError("The SMS service is not reachable right now.");
    else setError(r.message);
  };

  if (sent) {
    return (
      <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-2.5 py-2 text-xs text-emerald-800 ring-1 ring-emerald-200">
        <CheckCircle2 className="h-4 w-4" />
        {sent.demo ? "Not sent: SMS service unavailable" : "SMS sent to homeowner"} ·{" "}
        {new Date(sent.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-rose-600 py-2 text-xs font-semibold text-white hover:bg-rose-700"
      >
        <MessageSquare className="h-3.5 w-3.5" /> Request from Homeowner
      </button>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      className="space-y-2 rounded-lg bg-rose-50/60 p-2.5 ring-1 ring-rose-200"
    >
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold text-rose-900">Request via SMS (Vonage)</p>
        <button type="button" onClick={() => setOpen(false)} className="text-rose-400 hover:text-rose-600" aria-label="Cancel">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="flex items-center gap-1.5 rounded-md bg-white px-2 py-1.5 ring-1 ring-slate-200 focus-within:ring-rose-400">
        <Phone className="h-3.5 w-3.5 text-slate-400" />
        <input
          type="tel"
          value={phone}
          onChange={(e) => onPhone(e.target.value)}
          placeholder="Homeowner mobile, e.g. +49 170 1234567"
          className="w-full text-xs outline-none"
        />
      </div>
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        rows={4}
        className="w-full resize-y rounded-md bg-white px-2 py-1.5 text-xs ring-1 ring-slate-200 outline-none focus:ring-rose-400"
      />
      <div className="flex items-center justify-between">
        <span className="text-[10px] text-slate-400">{message.length} chars</span>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Send SMS
        </button>
      </div>
      {error && <p className="text-[11px] text-rose-700">{error}</p>}
    </form>
  );
}

// ---------------------------------------------------------------------------------------------

export function PhotoLightbox({ url, onClose }: { url: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6" onClick={onClose}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="Evidence photo" className="max-h-full max-w-full rounded-lg shadow-2xl" />
      <button type="button" onClick={onClose} className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Close">
        <X className="h-5 w-5" />
      </button>
    </div>
  );
}
