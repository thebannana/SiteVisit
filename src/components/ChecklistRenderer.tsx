"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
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
import type { SignerRole } from "@/lib/reportTypes";
import { cn } from "@/lib/utils";
import { StatusBadge } from "./StatusBadge";
import { MiniMarkdown } from "./MiniMarkdown";
import { segmentKey, type ItemsState, type Visibility } from "./checklistLogic";
import { useI18n } from "./i18n";

/** Drag payload used when dragging a photo from the Evidence Inspector / unassigned tray into an ImagePart slot. */
export const PHOTO_DRAG_TYPE = "application/x-copilot-photo";

export type SignatureRecord = { signedAt: string; signerName: string; signerRole?: SignerRole; phoneHint?: string; segmentKey: string };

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
  const { t } = useI18n();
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
    const pct = blockItems.length ? (done / blockItems.length) * 100 : 0;

    return (
      <section key={bi} className="card overflow-hidden">
        <button
          type="button"
          onClick={() => toggle(bi)}
          aria-expanded={!isCollapsed}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-subtle sm:px-5"
        >
          {/* The checklist's own block color, kept as a small accent only. */}
          <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-line" style={{ backgroundColor: block.backgroundColor }} aria-hidden />
          <span className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight">{block.name}</span>
          {blockItems.length > 0 && (
            <span className="hidden items-center gap-2 sm:flex">
              <span className="h-1.5 w-20 overflow-hidden rounded-full bg-track">
                <span className="block h-full rounded-full bg-bar" style={{ width: `${pct}%` }} />
              </span>
            </span>
          )}
          {blockItems.length > 0 && <span className="text-xs tabular-nums text-fg-2">{t("cl.complete", { done, total: blockItems.length })}</span>}
          <ChevronDown className={cn("h-4 w-4 shrink-0 text-fg-3 transition-transform", isCollapsed && "-rotate-90")} strokeWidth={1.8} />
        </button>

        {!isCollapsed && (
          <div className="divide-y divide-line border-t border-line">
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
                  <div className="flex items-center justify-between gap-2 bg-subtle px-4 py-2 sm:px-5">
                    <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-fg-2">
                      <span className="h-3 w-1 shrink-0 rounded-full" style={{ backgroundColor: segment.backgroundColor }} aria-hidden />
                      <span className="truncate">{segment.name}</span>
                    </span>
                    {signedLock && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-ok-bg px-2 py-0.5 text-[10px] font-medium text-ok">
                        <Lock className="h-3 w-3" strokeWidth={2} /> {t("cl.locked")}
                      </span>
                    )}
                  </div>
                  <div className={cn("space-y-2 p-3 sm:p-4", locked && "bg-subtle/40")}>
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
    <div className="space-y-3">
      {rendered}
      {hiddenCount > 0 && (
        <p className="flex items-center justify-center gap-1.5 py-2 text-xs text-fg-3">
          <EyeOff className="h-3.5 w-3.5" strokeWidth={1.6} /> {t("cl.hidden", { n: hiddenCount })}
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
  const { t } = useI18n();
  const result = items[item.id];
  const selected = selectedItemId === item.id;

  if (item.type === "Title") {
    return <h3 className="px-1 pt-2 text-sm font-semibold tracking-tight">{item.title}</h3>;
  }
  if (item.type === "Description") {
    return (
      <div className="flex gap-2.5 rounded-xl bg-subtle px-3.5 py-2.5 text-xs text-fg-2">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.8} />
        <div className="min-w-0 break-words">
          <p className="font-medium text-fg">{item.title}</p>
          {item.description && <MiniMarkdown className="mt-0.5 whitespace-pre-line" text={item.description} />}
        </div>
      </div>
    );
  }
  if (item.type === "PlannedLayout" || item.type === "Datasheets" || item.type === "ComponentList" || item.type === "CircuitPlan") {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-dashed border-line-strong px-3.5 py-2.5 text-xs text-fg-2">
        <LayoutGrid className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
        <span className="min-w-0 truncate font-medium">{item.title}</span>
        <span className="ml-auto shrink-0 rounded-full bg-tag-bg px-2 py-0.5 text-[10px] font-medium text-tag">{t("cl.displayOnly", { type: item.type })}</span>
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
        "cursor-pointer rounded-xl border bg-surface p-3.5 transition duration-150 hover:border-line-strong focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-fg ring-2 ring-ring" : "border-line",
        result?.status === "conflict" && !selected && "border-l-[3px] border-l-warn",
        result?.status === "missing" && !selected && "border-l-[3px] border-l-bad",
      )}
    >
      <div className="mb-2.5 flex items-start justify-between gap-3">
        <div className="min-w-0 break-words">
          <p className="text-sm font-medium">
            {title}
            {required && <span className="ml-0.5 text-bad">*</span>}
          </p>
          {description && <MiniMarkdown className="mt-0.5 whitespace-pre-line text-xs text-fg-2" text={description} />}
        </div>
        {result ? (
          <StatusBadge status={result.status} confidence={result.confidence} className="shrink-0" />
        ) : (
          <span className="shrink-0 rounded-full bg-tag-bg px-2 py-0.5 text-[11px] font-medium text-tag">{t("cl.pending")}</span>
        )}
      </div>

      {result?.conflictNote && (
        <p className="mb-2.5 flex items-start gap-1.5 rounded-lg bg-warn-bg px-2.5 py-1.5 text-xs text-warn">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} /> <span className="min-w-0 break-words">{result.conflictNote}</span>
        </p>
      )}

      <fieldset disabled={locked} onClick={(e) => e.stopPropagation()} className="min-w-0 disabled:opacity-70">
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
  const { t } = useI18n();
  const value = typeof result?.value === "string" ? result.value : "";
  if (item.isDropdown) {
    return (
      <select value={value} onChange={(e) => onChange(e.target.value || undefined)} className="field h-10 sm:h-9">
        <option value="">{t("cl.select")}</option>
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
              "min-h-9 rounded-full border px-3.5 py-1.5 text-xs font-medium transition duration-150 active:scale-[0.97]",
              active ? "border-btn bg-btn text-btn-fg" : "border-line bg-surface text-fg hover:border-line-strong hover:bg-subtle",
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
    <div className="space-y-1.5">
      {item.parts.map((p) => (
        <label key={p.id} className="flex cursor-pointer items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 shrink-0 rounded accent-current text-fg"
            checked={values.includes(p.id)}
            onChange={(e) => onChange(e.target.checked ? [...values, p.id] : values.filter((v) => v !== p.id))}
          />
          <span className="min-w-0 break-words">{p.text}</span>
          {p.required && <span className="text-bad">*</span>}
        </label>
      ))}
    </div>
  );
}

function FreetextInput({ item, result, onCommit }: { item: FreetextItem; result?: FilledItemResult; onCommit: (v: string | undefined) => void }) {
  const { t } = useI18n();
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
  return item.isSingleLine ? (
    <input className="field h-10 sm:h-9" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} placeholder={t("cl.typeAnswer")} />
  ) : (
    <textarea
      className="field resize-y py-2"
      rows={Math.min(Math.max(item.rows || 3, 2), 8)}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      placeholder={t("cl.typeAnswer")}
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
  const { t } = useI18n();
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
        "min-w-0 rounded-xl border border-dashed p-2.5 transition duration-150",
        over ? "border-fg bg-subtle" : urls.length ? "border-line" : part.required ? "border-bad/50" : "border-line-strong",
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="truncate text-xs font-medium" title={part.title}>
          {part.title}
          {part.required && <span className="text-bad">*</span>}
        </p>
        <span className="shrink-0 text-[10px] tabular-nums text-fg-3">
          {urls.length}/{part.maxAttachments} · {part.allowedAttachmentType}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {urls.map((url) => (
          <div key={url} className="group relative h-16 w-16 overflow-hidden rounded-lg bg-subtle">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={part.title} className="h-full w-full object-cover" />
            {!locked && (
              <button
                type="button"
                onClick={() => onRemove(url)}
                className="absolute top-0.5 right-0.5 rounded-full bg-black/60 p-0.5 text-white sm:hidden sm:group-hover:block"
                aria-label={t("cl.removePhoto")}
              >
                <X className="h-3 w-3" strokeWidth={2} />
              </button>
            )}
          </div>
        ))}
        {!full && !locked && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex h-16 w-16 flex-col items-center justify-center gap-0.5 rounded-lg bg-subtle text-[10px] text-fg-3 transition hover:bg-subtle-2 hover:text-fg"
          >
            <ImagePlus className="h-4 w-4" strokeWidth={1.6} />
            {t("cl.dropAdd")}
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
  const { t, formatDateTime } = useI18n();
  const who = t(item.signingPersonType === "User" ? "cl.who.User" : item.signingPersonType === "Customer" ? "cl.who.Customer" : "cl.who.Other");
  const meta = [t("cl.sigMeta", { who }), item.locksSegment ? t("cl.locksSegment") : null, t("cl.neverAuto")].filter(Boolean).join(" · ");
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3.5">
      <div className="flex min-w-0 items-center gap-3">
        <span className="icon-tile h-9 w-9">
          <FileSignature className="h-[18px] w-[18px]" strokeWidth={1.6} />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium">
            {item.title}
            {item.required && <span className="text-bad">*</span>}
          </p>
          <p className="text-xs text-fg-2">{meta}</p>
        </div>
      </div>
      {signature ? (
        <div className="flex flex-col items-end gap-0.5 text-right">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ok-bg px-2.5 py-1 text-xs font-medium text-ok">
            <Lock className="h-3 w-3" strokeWidth={2} />
            {t("cl.signedByName", { name: signature.signerName })}
            {signature.signerRole && <span className="font-normal opacity-80">· {t(`cl.role.${signature.signerRole}`)}</span>}
          </span>
          <span className="text-[11px] text-fg-3">
            {formatDateTime(signature.signedAt)}
            {signature.phoneHint && ` · ${t("cl.smsVerified", { hint: signature.phoneHint.replace(/•/g, "") })}`}
          </span>
        </div>
      ) : readOnly ? (
        <span className="text-xs text-fg-3">{t("cl.notSigned")}</span>
      ) : (
        <button type="button" onClick={() => onRequestSign(item, segKey)} className="btn-primary h-9 px-3.5 text-xs">
          <PenLine className="h-3.5 w-3.5" strokeWidth={1.8} />
          {item.locksSegment ? t("cl.signLock") : t("cl.sign")}
        </button>
      )}
    </div>
  );
}
