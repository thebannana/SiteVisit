"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Edit3, Filter, X } from "lucide-react";
import type { ChecklistItem, SignatureItem } from "@/types/checklist.types";
import type { FilledItemResult } from "@/types/copilot";
import { cn } from "@/lib/utils";
import { ChecklistRenderer, type SignatureRecord } from "./ChecklistRenderer";
import { computeVisibility, type ItemsState } from "./checklistLogic";
import type { Entry, EntryType } from "./entriesStore";
import { useI18n } from "./i18n";
import { FILLABLE_TYPES, allItems } from "./mockData";
import { EvidenceInspector, PhotoLightbox, RedFlagsBanner } from "./RightPanel";
import { SignatureLockModal } from "./SignatureLockModal";
import { StatusBadge } from "./StatusBadge";
import VoiceCopilotWidget from "./VoiceCopilotWidget";

interface Props {
  entry: Entry;
  initialReadOnly?: boolean;
  onSave: (updated: Entry) => void;
  onBack: () => void;
}

export function PreviewEditView({ entry, initialReadOnly = false, onSave, onBack }: Props) {
  const { t, formatDate } = useI18n();

  const [readOnly, setReadOnly] = useState(initialReadOnly);
  const [title, setTitle] = useState(entry.title);
  const [type, setType] = useState<EntryType>(entry.type);
  const [tags, setTags] = useState<string[]>(entry.tags);
  const [tagInput, setTagInput] = useState("");
  const [notes, setNotes] = useState(entry.notes);
  const [items, setItems] = useState<ItemsState>(entry.itemsState);
  const [lockedSegments, setLockedSegments] = useState<Set<string>>(new Set(entry.lockedSegments));
  const [signatures, setSignatures] = useState<Record<string, SignatureRecord>>(entry.signatures);
  const [dirty, setDirty] = useState(false);

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [signing, setSigning] = useState<{ item: SignatureItem; segKey: string } | null>(null);
  const [homeownerPhone, setHomeownerPhone] = useState("");
  const [smsSent, setSmsSent] = useState<Record<string, { at: string; demo: boolean }>>({});
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  // Warn on browser tab close when dirty
  useEffect(() => {
    if (!dirty || readOnly) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty, readOnly]);

  const checklist = entry.checklist;
  const visibility = useMemo(() => computeVisibility(checklist, items), [checklist, items]);
  const itemById = useMemo(() => new Map(allItems(checklist).map((i) => [i.id, i])), [checklist]);

  const baseResult = (itemId: string): FilledItemResult =>
    items[itemId] ?? { itemId, status: "missing", confidence: 0, evidence: [] };

  const editValue = (itemId: string, value: string | string[] | undefined) => {
    setDirty(true);
    setItems((prev) => {
      const cur = prev[itemId] ?? baseResult(itemId);
      const empty = value === undefined || (Array.isArray(value) && value.length === 0);
      return {
        ...prev,
        [itemId]: {
          ...cur,
          value,
          status: empty ? "missing" : "verified",
          confidence: empty ? 0 : 1,
          conflictNote: empty ? cur.conflictNote : undefined,
        },
      };
    });
  };

  const addPhotos = (itemId: string, partId: string, urls: string[]) => {
    setDirty(true);
    setItems((prev) => {
      const cur = prev[itemId] ?? baseResult(itemId);
      const existing = cur.imageParts?.[partId] ?? [];
      const merged = [...existing, ...urls.filter((u) => !existing.includes(u))];
      return {
        ...prev,
        [itemId]: {
          ...cur,
          imageParts: { ...cur.imageParts, [partId]: merged },
          status: "verified",
          confidence: 1,
          conflictNote: undefined,
        },
      };
    });
  };

  const uploadPhotos = (itemId: string, partId: string, files: File[]) => {
    const urls = files.map((f) => URL.createObjectURL(f));
    addPhotos(itemId, partId, urls);
  };

  const removePhoto = (itemId: string, partId: string, url: string) => {
    setDirty(true);
    setItems((prev) => {
      const cur = prev[itemId];
      if (!cur) return prev;
      const imageParts = {
        ...cur.imageParts,
        [partId]: (cur.imageParts?.[partId] ?? []).filter((u) => u !== url),
      };
      const any = Object.values(imageParts).some((l) => l.length > 0);
      return {
        ...prev,
        [itemId]: { ...cur, imageParts, status: any ? "verified" : "missing", confidence: any ? 1 : 0 },
      };
    });
  };

  const visibleFillable = allItems(checklist).filter(
    (i) => FILLABLE_TYPES.has(i.type) && visibility.items.has(i.id),
  );
  const counts = { filled: 0, verified: 0, conflict: 0, missing: 0 };
  for (const i of visibleFillable) {
    const s = items[i.id]?.status;
    if (s) counts[s]++;
  }
  const complete = counts.filled + counts.verified;
  const progressPct = visibleFillable.length ? Math.round((complete / visibleFillable.length) * 100) : entry.progress;

  const attentionItems = visibleFillable
    .filter((i) => items[i.id] && (items[i.id].status === "missing" || items[i.id].status === "conflict"))
    .sort((a, b) => (items[a.id].status === "conflict" ? -1 : 1) - (items[b.id].status === "conflict" ? -1 : 1))
    .map((i) => ({ item: i, result: items[i.id] }));

  const selectedItem: ChecklistItem | null = selectedItemId ? itemById.get(selectedItemId) ?? null : null;

  const signingSegmentName = (() => {
    if (!signing) return "";
    const [bi, si] = signing.segKey.split(":").map(Number);
    return checklist.blocks[bi]?.segments[si]?.name ?? "";
  })();

  const sourcePhotos = useMemo(() => {
    const urls = new Set<string>();
    entry.runResult?.unassignedPhotos.forEach((p) => urls.add(p.fileUrl));
    Object.values(items).forEach((it) => {
      it.evidence.forEach((ev) => {
        if (ev.type === "photo") urls.add(ev.fileUrl);
      });
    });
    return Array.from(urls);
  }, [entry.runResult, items]);

  const missingItemTitles = attentionItems
    .filter((a) => a.result.status === "missing")
    .map((a) => a.item.title);

  const persist = (nextStatus: Entry["status"]) => {
    const updated: Entry = {
      ...entry,
      title: title.trim() || entry.title,
      type,
      tags,
      notes,
      excerpt: notes.trim() || entry.excerpt,
      status: nextStatus,
      progress: nextStatus === "completed" ? 100 : progressPct,
      itemsState: items,
      signatures,
      lockedSegments: Array.from(lockedSegments),
      updatedAt: new Date().toISOString(),
    };
    setDirty(false);
    onSave(updated);
  };

  const attemptLeave = () => {
    if (dirty && !readOnly) setConfirmDiscardOpen(true);
    else onBack();
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-24 lg:pb-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={attemptLeave}
            aria-label={t("back")}
            className="focus-mono flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h1 className="truncate text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-2xl">
                {t("reviewEntry")}
              </h1>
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
            </div>
            <p className="truncate text-xs text-[var(--text-secondary)]">{formatDate(entry.updatedAt)}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {readOnly ? (
            <button
              type="button"
              onClick={() => setReadOnly(false)}
              className="focus-mono inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--accent-bg)] px-4 text-sm font-medium text-[var(--accent-fg)]"
            >
              <Edit3 className="h-4 w-4" /> {t("editBtn")}
            </button>
          ) : (
            <button
              type="button"
              onClick={attemptLeave}
              className="focus-mono h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              {t("cancel")}
            </button>
          )}
        </div>
      </div>

      {/* Main Grid: Stacked Cards (left) + Sticky Summary (right on lg+, below on <lg) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          {/* Card 1: Entry Info */}
          <section
            className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            style={{ boxShadow: "var(--shadow-soft)" }}
          >
            <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">{t("entryInfo")}</h2>
            </div>
            <div className="divide-y divide-[var(--border-subtle)]">
              <div className="flex flex-col gap-1.5 p-4 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">{t("titleField")}</span>
                <input
                  type="text"
                  disabled={readOnly}
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setDirty(true);
                  }}
                  className="focus-mono h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 text-base text-[var(--text-primary)] disabled:opacity-70 sm:max-w-sm sm:text-sm"
                />
              </div>

              <div className="flex items-center justify-between gap-4 p-4">
                <span className="text-xs font-medium text-[var(--text-secondary)]">{t("stepType")}</span>
                <select
                  disabled={readOnly}
                  value={type}
                  onChange={(e) => {
                    setType(e.target.value as EntryType);
                    setDirty(true);
                  }}
                  className="focus-mono h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 text-sm text-[var(--text-primary)] disabled:opacity-70"
                >
                  <option value="image">{t("typeImage")}</option>
                  <option value="audio">{t("typeAudio")}</option>
                  <option value="transcript">{t("typeTranscript")}</option>
                  <option value="notes">{t("typeNotes")}</option>
                </select>
              </div>

              <div className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">{t("tagsField")}</span>
                  {!readOnly && (
                    <input
                      type="text"
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && tagInput.trim()) {
                          e.preventDefault();
                          const next = tagInput.trim();
                          if (!tags.includes(next)) {
                            setTags((prev) => [...prev, next]);
                            setDirty(true);
                          }
                          setTagInput("");
                        }
                      }}
                      placeholder={t("tagsPlaceholder")}
                      className="focus-mono h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 text-xs text-[var(--text-primary)]"
                    />
                  )}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)]"
                    >
                      {tag}
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            setTags((prev) => prev.filter((x) => x !== tag));
                            setDirty(true);
                          }}
                          className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Card 2: Source Files + Untouched VoiceCopilotWidget */}
          <section
            className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            style={{ boxShadow: "var(--shadow-soft)" }}
          >
            <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">{t("sourceFiles")}</h2>
            </div>
            <div className="space-y-4 p-4">
              {sourcePhotos.length > 0 && (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
                  {sourcePhotos.map((url) => (
                    <button
                      key={url}
                      type="button"
                      onClick={() => setLightbox(url)}
                      className="aspect-square overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:opacity-90"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={url} alt="Site evidence" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
              <VoiceCopilotWidget
                missingItems={missingItemTitles}
                onVoiceNote={(note) => {
                  setNotes((prev) => (prev ? `${prev}\n${note.quote}` : note.quote));
                  setDirty(true);
                }}
              />
            </div>
          </section>

          {/* Card 3: Processed Checklist */}
          <section
            className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            style={{ boxShadow: "var(--shadow-soft)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">{t("processedContent")}</h2>
              <button
                type="button"
                onClick={() => setAttentionOnly((v) => !v)}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors",
                  attentionOnly
                    ? "border-[var(--text-primary)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]",
                )}
              >
                <Filter className="h-3.5 w-3.5" />
                {attentionOnly ? t("showingAttention") : t("attentionOnly")}
              </button>
            </div>
            <div className="p-4">
              <ChecklistRenderer
                checklist={checklist}
                items={items}
                visibility={visibility}
                selectedItemId={selectedItemId}
                onSelect={setSelectedItemId}
                onEditValue={editValue}
                onAddPhotos={addPhotos}
                onRemovePhoto={removePhoto}
                onUploadPhotos={uploadPhotos}
                lockedSegments={lockedSegments}
                signatures={signatures}
                onRequestSign={(item, segKey) => setSigning({ item, segKey })}
                attentionOnly={attentionOnly}
                readOnly={readOnly}
              />
            </div>
          </section>

          {/* Card 4: Consultant Notes */}
          <section
            className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            style={{ boxShadow: "var(--shadow-soft)" }}
          >
            <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">{t("notesCard")}</h2>
            </div>
            <div className="p-4">
              <textarea
                rows={4}
                disabled={readOnly}
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  setDirty(true);
                }}
                placeholder={t("notesPlaceholder")}
                className="focus-mono w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 text-base text-[var(--text-primary)] disabled:opacity-70 sm:text-sm"
              />
            </div>
          </section>
        </div>

        {/* Right Column: Sticky Summary + Red Flags + Evidence Inspector */}
        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <div
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
            style={{ boxShadow: "var(--shadow-soft)" }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">{t("summaryTitle")}</h2>
              <StatusBadge
                status={
                  entry.status === "completed"
                    ? "verified"
                    : entry.status === "failed"
                    ? "missing"
                    : "filled"
                }
              />
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[var(--bg-subtle)] p-2.5">
                <p className="text-lg font-semibold tabular-nums text-[var(--text-primary)]">{complete}</p>
                <p className="text-[11px] text-[var(--text-secondary)]">{t("filledCount")}</p>
              </div>
              <div className="rounded-xl bg-[var(--bg-subtle)] p-2.5">
                <p className="text-lg font-semibold tabular-nums text-[var(--text-primary)]">{counts.missing}</p>
                <p className="text-[11px] text-[var(--text-secondary)]">{t("missingCount")}</p>
              </div>
              <div className="rounded-xl bg-[var(--bg-subtle)] p-2.5">
                <p className="text-lg font-semibold tabular-nums text-[var(--text-primary)]">{counts.conflict}</p>
                <p className="text-[11px] text-[var(--text-secondary)]">{t("conflictCount")}</p>
              </div>
            </div>

            {!readOnly && (
              <div className="mt-4 hidden space-y-2 lg:block">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => persist("draft")}
                    className="focus-mono h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  >
                    {t("saveAsDraft")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReadOnly(true)}
                    className="focus-mono h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  >
                    {t("previewBtn")}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => persist("completed")}
                  className="focus-mono flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-bg)] text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] active:scale-[0.98]"
                >
                  <Check className="h-4 w-4" /> {t("confirmFinish")}
                </button>
              </div>
            )}
          </div>

          {entry.runResult && <RedFlagsBanner flags={entry.runResult.flags} onOpenPhoto={setLightbox} />}

          <EvidenceInspector
            item={selectedItem}
            result={selectedItemId ? items[selectedItemId] : undefined}
            run={entry.runResult}
            attentionItems={attentionItems}
            onSelectItem={setSelectedItemId}
            onOpenPhoto={setLightbox}
            homeownerPhone={homeownerPhone}
            onHomeownerPhone={setHomeownerPhone}
            smsSent={smsSent}
            onSmsSent={(itemId, demo) =>
              setSmsSent((prev) => ({ ...prev, [itemId]: { at: new Date().toISOString(), demo } }))
            }
          />
        </aside>
      </div>

      {/* Mobile/Tablet Sticky Bottom Action Bar */}
      {!readOnly && (
        <div
          className="fixed inset-x-0 bottom-0 z-20 flex items-center gap-2 border-t border-[var(--border-subtle)] px-4 py-3 backdrop-blur-xl lg:hidden"
          style={{
            backgroundColor: "var(--bar-translucent)",
            paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
          }}
        >
          <button
            type="button"
            onClick={() => persist("draft")}
            className="h-11 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-primary)]"
          >
            {t("saveAsDraft")}
          </button>
          <button
            type="button"
            onClick={() => persist("completed")}
            className="h-11 flex-[1.5] rounded-xl bg-[var(--accent-bg)] text-sm font-medium text-[var(--accent-fg)]"
          >
            {t("confirmFinish")}
          </button>
        </div>
      )}

      {/* Unsaved Changes Confirm Sheet/Dialog */}
      {confirmDiscardOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setConfirmDiscardOpen(false)}
        >
          <div
            className="w-full rounded-t-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl sm:max-w-sm sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--border-strong)] sm:hidden" />
            <h3 className="text-base font-semibold text-[var(--text-primary)]">{t("unsavedTitle")}</h3>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">{t("unsavedBody")}</p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="h-11 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm font-medium text-[var(--text-primary)] sm:h-10"
              >
                {t("keepEditing")}
              </button>
              <button
                type="button"
                onClick={onBack}
                className="h-11 flex-1 rounded-xl bg-[var(--accent-bg)] text-sm font-medium text-[var(--accent-fg)] sm:h-10"
              >
                {t("discardChanges")}
              </button>
            </div>
          </div>
        </div>
      )}

      {signing && (
        <SignatureLockModal
          item={signing.item}
          segmentName={signingSegmentName}
          onClose={() => setSigning(null)}
          onSigned={(signerName) => {
            const { item, segKey } = signing;
            setSignatures((prev) => ({
              ...prev,
              [item.id]: { signedAt: new Date().toISOString(), signerName, segmentKey: segKey },
            }));
            if (item.locksSegment) setLockedSegments((prev) => new Set(prev).add(segKey));
            setDirty(true);
            setSigning(null);
          }}
        />
      )}

      {lightbox && <PhotoLightbox url={lightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}
