"use client";

import { useRef, useState } from "react";
import {
  ChevronDown,
  EyeOff,
  FileSignature,
  ImagePlus,
  Info,
  LayoutGrid,
  Lock,
  PenLine,
  X,
} from "lucide-react";
import type {
  Checklist,
  ChecklistItem,
  CheckboxItem,
  FreetextItem,
  ImageItem,
  ImagePart,
  RadioItem,
  SignatureItem,
} from "@/types/checklist.types";
import type { FilledItemResult } from "@/types/copilot";
import { cn } from "@/lib/utils";
import { StatusBadge } from "./StatusBadge";
import { MiniMarkdown } from "./MiniMarkdown";
import { segmentKey, type ItemsState, type Visibility } from "./checklistLogic";
import { formatDateTime } from "@/lib/format";

/** Drag payload used when dragging a photo from the Evidence Inspector / unassigned tray into an ImagePart slot. */
export const PHOTO_DRAG_TYPE = "application/x-copilot-photo";

export type SignatureRecord = { signedAt: string; signerName: string; segmentKey: string };

type Props = {
  checklist: Checklist;
  items: ItemsState;
  visibility: Visibility;
  selectedItemId: string | null;
  onSelect: (id: string) => void;
  onEditValue: (itemId: string, value: string | string[] | undefined) => void;
  onAddPhotos: (itemId: string, partId: string, urls: string[]) => void;
  onRemovePhoto: (itemId: string, partId: string, url: string) => void;
  /** Files dropped from the computer into a photo slot (uploaded to the report first). */
  onUploadPhotos: (itemId: string, partId: string, files: File[]) => void;
  lockedSegments: Set<string>;
  signatures: Record<string, SignatureRecord>;
  onRequestSign: (item: SignatureItem, segKey: string) => void;
  attentionOnly: boolean;
  /** Closed report: nothing can be edited or signed. */
  readOnly?: boolean;
};


export function ChecklistRenderer(props: Props) {
  const { checklist, items, visibility, lockedSegments, attentionOnly } = props;
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());

  const toggle = (bi: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(bi)) next.delete(bi);
      else next.add(bi);
      return next;
    });

  const needsAttention = (item: ChecklistItem) => {
    const s = items[item.id]?.status;
    return s === "missing" || s === "conflict";
  };

  let hiddenCount = 0;

  const rendered = checklist.blocks.map((block, bi) => {
    if (!visibility.blocks.has(bi)) {
      hiddenCount++;
      return null;
    }
    const isCollapsed = collapsed.has(bi);
    const blockItems = block.segments.flatMap((s) => s.items).filter((i) => visibility.items.has(i.id) && items[i.id]);
    const done = blockItems.filter((i) => ["filled", "verified"].includes(items[i.id].status)).length;

    return (
      <section key={bi} className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <button
          type="button"
          onClick={() => toggle(bi)}
          className="flex w-full items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-3 text-left text-[var(--text-primary)]"
        >
          <span className="text-sm font-semibold tracking-tight">{block.name}</span>
          <span className="flex items-center gap-3 text-xs font-medium text-[var(--text-secondary)]">
            {blockItems.length > 0 && (
              <span className="tabular-nums">
                {done}/{blockItems.length} complete
              </span>
            )}
            <ChevronDown className={cn("h-4 w-4 transition-transform", isCollapsed && "-rotate-90")} />
          </span>
        </button>

        {!isCollapsed && (
          <div className="divide-y divide-[var(--border-subtle)]">
            {block.segments.map((segment, si) => {
              const key = segmentKey(bi, si);
              if (!visibility.segments.has(key)) {
                hiddenCount++;
                return null;
              }
              const signedLock = lockedSegments.has(key);
              const locked = signedLock || !!props.readOnly;
              const segItems = segment.items.filter((item) => {
                if (!visibility.items.has(item.id)) {
                  hiddenCount++;
                  return false;
                }
                if (attentionOnly) return needsAttention(item);
                return true;
              });
              if (attentionOnly && segItems.length === 0) return null;

              return (
                <div key={key}>
                  <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)]">
                    <span>{segment.name}</span>
                    {signedLock && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-medium"
                        style={{ backgroundColor: "var(--status-success-bg)", color: "var(--status-success-fg)" }}
                      >
                        <Lock className="h-3 w-3" /> Signed & locked
                      </span>
                    )}
                  </div>
                  <div className={cn("space-y-2.5 p-3.5", locked && "opacity-90")}>
                    {segItems.map((item) => (
                      <ItemCard key={item.id} item={item} segKey={key} locked={locked} {...props} />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  });

  return (
    <div className="space-y-4">
      {rendered}
      {hiddenCount > 0 && (
        <p className="flex items-center justify-center gap-1.5 text-xs text-slate-400">
          <EyeOff className="h-3.5 w-3.5" /> {hiddenCount} element(s) hidden by conditional logic
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

function ItemCard({
  item,
  segKey,
  locked,
  items,
  selectedItemId,
  onSelect,
  onEditValue,
  onAddPhotos,
  onRemovePhoto,
  onUploadPhotos,
  signatures,
  onRequestSign,
  readOnly,
}: Props & { item: ChecklistItem; segKey: string; locked: boolean }) {
  const result = items[item.id];
  const selected = selectedItemId === item.id;

  if (item.type === "Title") {
    return <h3 className="px-1 pt-2 text-sm font-bold text-slate-800">{item.title}</h3>;
  }
  if (item.type === "Description") {
    return (
      <div className="flex gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
        <div>
          <p className="font-semibold text-slate-700">{item.title}</p>
          {item.description && <MiniMarkdown className="mt-0.5 whitespace-pre-line" text={item.description} />}
        </div>
      </div>
    );
  }
  if (item.type === "PlannedLayout" || item.type === "Datasheets" || item.type === "ComponentList" || item.type === "CircuitPlan") {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-dashed border-slate-200 px-3 py-2 text-xs text-slate-500">
        <LayoutGrid className="h-3.5 w-3.5" />
        <span className="font-medium">{item.title}</span>
        <span className="ml-auto rounded bg-slate-100 px-1.5 py-0.5 text-[10px] uppercase">{item.type} · display only</span>
      </div>
    );
  }
  if (item.type === "Signature") {
    return <SignatureCard item={item} segKey={segKey} signature={signatures[item.id]} onRequestSign={onRequestSign} readOnly={readOnly} />;
  }

  const title = item.title;
  const description = item.description;
  const required = item.type === "Radio" || item.type === "Freetext" ? item.required : undefined;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(item.id)}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onSelect(item.id)}
      className={cn(
        "focus-mono cursor-pointer rounded-xl border bg-[var(--bg-surface)] p-3.5 transition-all hover:border-[var(--border-strong)]",
        selected ? "border-[var(--text-primary)] ring-2 ring-[var(--focus-ring)]" : "border-[var(--border-subtle)]",
      )}
    >
      <div className="mb-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            {title}
            {required && <span className="ml-0.5 text-[var(--status-danger-fg)]">*</span>}
          </p>
          {description && (
            <MiniMarkdown className="mt-0.5 whitespace-pre-line text-xs text-[var(--text-secondary)]" text={description} />
          )}
        </div>
        {result ? (
          <StatusBadge status={result.status} confidence={result.confidence} className="shrink-0" />
        ) : (
          <span className="shrink-0 rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
            Pending
          </span>
        )}
      </div>

      {result?.conflictNote && (
        <p
          className="mb-2 rounded-xl px-2.5 py-1.5 text-xs font-medium"
          style={{ backgroundColor: "var(--status-warning-bg)", color: "var(--status-warning-fg)" }}
        >
          ⚠ {result.conflictNote}
        </p>
      )}

      <fieldset disabled={locked} onClick={(e) => e.stopPropagation()} className="disabled:opacity-70">
        {item.type === "Radio" && <RadioInput item={item} result={result} onChange={(v) => onEditValue(item.id, v)} />}
        {item.type === "Checkbox" && <CheckboxInput item={item} result={result} onChange={(v) => onEditValue(item.id, v)} />}
        {item.type === "Freetext" && <FreetextInput item={item} result={result} onCommit={(v) => onEditValue(item.id, v)} />}
        {item.type === "Image" && (
          <ImageSlots
            item={item}
            result={result}
            locked={locked}
            onAdd={(partId, urls) => onAddPhotos(item.id, partId, urls)}
            onAddFiles={(partId, files) => onUploadPhotos(item.id, partId, files)}
            onRemove={(partId, url) => onRemovePhoto(item.id, partId, url)}
          />
        )}
      </fieldset>
    </div>
  );
}

function RadioInput({ item, result, onChange }: { item: RadioItem; result?: FilledItemResult; onChange: (v: string | undefined) => void }) {
  const value = typeof result?.value === "string" ? result.value : "";
  if (item.isDropdown) {
    return (
      <select
        value={value}
        onChange={(e) => onChange(e.target.value || undefined)}
        className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm focus:border-sky-400 focus:outline-none"
      >
        <option value="">— Select —</option>
        {item.parts.map((p) => (
          <option key={p.id} value={p.id}>
            {p.text}
          </option>
        ))}
      </select>
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {item.parts.map((p) => {
        const active = value === p.id;
        return (
          <button
            type="button"
            key={p.id}
            onClick={() => onChange(active ? undefined : p.id)}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
              active
                ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]",
            )}
            aria-pressed={active}
          >
            {p.text}
          </button>
        );
      })}
    </div>
  );
}

function CheckboxInput({ item, result, onChange }: { item: CheckboxItem; result?: FilledItemResult; onChange: (v: string[]) => void }) {
  const values = Array.isArray(result?.value) ? result.value : [];
  return (
    <div className="space-y-1">
      {item.parts.map((p) => (
        <label key={p.id} className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-slate-300 accent-sky-600"
            checked={values.includes(p.id)}
            onChange={(e) => onChange(e.target.checked ? [...values, p.id] : values.filter((v) => v !== p.id))}
          />
          {p.text}
          {p.required && <span className="text-rose-500">*</span>}
        </label>
      ))}
    </div>
  );
}

function FreetextInput({ item, result, onCommit }: { item: FreetextItem; result?: FilledItemResult; onCommit: (v: string | undefined) => void }) {
  const initial = typeof result?.value === "string" ? result.value : "";
  const [draft, setDraft] = useState(initial);
  const [lastInitial, setLastInitial] = useState(initial);
  if (initial !== lastInitial) {
    setLastInitial(initial);
    setDraft(initial);
  }
  const commit = () => {
    if (draft !== initial) onCommit(draft.trim() ? draft : undefined);
  };
  const cls = "w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-sky-400 focus:outline-none";
  return item.isSingleLine ? (
    <input className={cls} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} placeholder="Type an answer…" />
  ) : (
    <textarea
      className={cn(cls, "resize-y")}
      rows={Math.min(Math.max(item.rows || 3, 2), 8)}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      placeholder="Type an answer…"
    />
  );
}

function acceptFor(part: ImagePart): string {
  switch (part.allowedAttachmentType) {
    case "Image":
      return "image/*";
    case "Pdf":
      return "application/pdf";
    case "Video":
      return "video/*";
    case "Both":
      return "image/*,application/pdf";
    default:
      return "image/*,application/pdf,video/*";
  }
}

function ImageSlots({
  item,
  result,
  locked,
  onAdd,
  onAddFiles,
  onRemove,
}: {
  item: ImageItem;
  result?: FilledItemResult;
  locked: boolean;
  onAdd: (partId: string, urls: string[]) => void;
  onAddFiles: (partId: string, files: File[]) => void;
  onRemove: (partId: string, url: string) => void;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {item.parts.map((part) => (
        <ImageSlot
          key={part.id}
          part={part}
          urls={result?.imageParts?.[part.id] ?? []}
          locked={locked}
          onAdd={(urls) => onAdd(part.id, urls)}
          onAddFiles={(files) => onAddFiles(part.id, files)}
          onRemove={(url) => onRemove(part.id, url)}
        />
      ))}
    </div>
  );
}

function ImageSlot({
  part,
  urls,
  locked,
  onAdd,
  onAddFiles,
  onRemove,
}: {
  part: ImagePart;
  urls: string[];
  locked: boolean;
  onAdd: (urls: string[]) => void;
  onAddFiles: (files: File[]) => void;
  onRemove: (url: string) => void;
}) {
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const full = urls.length >= part.maxAttachments;

  const addFiles = (files: FileList | File[]) => {
    const list = Array.from(files)
      .filter((f) => !f.name.startsWith("._"))
      .slice(0, part.maxAttachments - urls.length);
    if (list.length) onAddFiles(list);
  };

  return (
    <div
      onDragOver={(e) => {
        if (locked || full) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (locked || full) return;
        const dragged = e.dataTransfer.getData(PHOTO_DRAG_TYPE);
        if (dragged) onAdd([dragged]);
        else if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
      }}
      className={cn(
        "rounded-lg border-2 border-dashed p-2 transition-colors",
        over ? "border-sky-500 bg-sky-50" : urls.length ? "border-slate-200" : part.required ? "border-rose-200" : "border-slate-200",
      )}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="truncate text-xs font-medium text-slate-700" title={part.title}>
          {part.title}
          {part.required && <span className="text-rose-500">*</span>}
        </p>
        <span className="shrink-0 text-[10px] tabular-nums text-slate-400">
          {urls.length}/{part.maxAttachments} · {part.allowedAttachmentType}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {urls.map((url) => (
          <div key={url} className="group relative h-16 w-16 overflow-hidden rounded-md bg-slate-100">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={part.title} className="h-full w-full object-cover" />
            {!locked && (
              <button
                type="button"
                onClick={() => onRemove(url)}
                className="absolute right-0.5 top-0.5 hidden rounded-full bg-black/60 p-0.5 text-white group-hover:block"
                aria-label="Remove photo"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}
        {!full && !locked && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex h-16 w-16 flex-col items-center justify-center gap-0.5 rounded-md bg-slate-50 text-[10px] text-slate-400 hover:bg-sky-50 hover:text-sky-600"
          >
            <ImagePlus className="h-4 w-4" />
            Drop / add
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={acceptFor(part)}
        className="hidden"
        onChange={(e) => {
          if (e.target.files) addFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function SignatureCard({
  item,
  segKey,
  signature,
  onRequestSign,
  readOnly,
}: {
  item: SignatureItem;
  segKey: string;
  signature?: SignatureRecord;
  onRequestSign: (item: SignatureItem, segKey: string) => void;
  readOnly?: boolean;
}) {
  const who = { User: "Consultant", Customer: "Customer", Other: "Other person" }[item.signingPersonType];
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5">
      <div className="flex items-center gap-2.5">
        <FileSignature className="h-5 w-5 text-[var(--text-primary)]" />
        <div>
          <p className="text-sm font-medium text-[var(--text-primary)]">
            {item.title}
            {item.required && <span className="ml-0.5 text-[var(--status-danger-fg)]">*</span>}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            {who} signature{item.locksSegment ? " · locks this segment" : ""} · never auto-filled
          </p>
        </div>
      </div>
      {signature ? (
        <span
          className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium"
          style={{ backgroundColor: "var(--status-success-bg)", color: "var(--status-success-fg)" }}
        >
          <Lock className="h-3 w-3" /> Signed by {signature.signerName} · {formatDateTime(signature.signedAt)}
        </span>
      ) : readOnly ? (
        <span className="text-xs text-[var(--text-tertiary)]">Not signed</span>
      ) : (
        <button
          type="button"
          onClick={() => onRequestSign(item, segKey)}
          className="focus-mono inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--accent-bg)] px-3.5 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
        >
          <PenLine className="h-3.5 w-3.5" />
          {item.locksSegment ? "Sign & Lock" : "Sign"}
        </button>
      )}
    </div>
  );
}
