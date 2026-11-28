"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  FileJson,
  FileText,
  Image as ImageIcon,
  Loader2,
  Mic,
  Plus,
  RefreshCw,
  StickyNote,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { Checklist } from "@/types/checklist.types";
import type { CopilotRunResult } from "@/types/copilot";
import { cn } from "@/lib/utils";
import { callApi } from "./api";
import type { Entry, EntryType } from "./entriesStore";
import { useI18n } from "./i18n";
import { PIPELINE_STAGES, type StageState, type UploadedJson, type UploadedPhoto } from "./LeftPanel";
import {
  DEMO_CHECKLIST,
  PRESET_VISITS,
  mockResultForChecklist,
  mockResultForVisit,
  type Transcript,
} from "./mockData";

export type WizardStep = "type" | "upload" | "details" | "processing" | "review" | "done";

interface UploadedFileItem {
  id: string;
  name: string;
  size: number;
  kind: "image" | "json" | "audio" | "other";
  progress: number;
  status: "uploading" | "complete";
}

interface Props {
  onSaveDraft: (entry: Entry) => void;
  onReviewEntry: (entry: Entry) => void;
  onGoToHistory: () => void;
}

const isJunk = (f: File) => {
  const path = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
  return path.includes("__MACOSX/") || f.name.startsWith("._");
};

function isRunResult(x: unknown): x is CopilotRunResult {
  return (
    !!x &&
    typeof x === "object" &&
    "items" in x &&
    "checklistTemplate" in x &&
    Array.isArray((x as CopilotRunResult).checklistTemplate?.blocks)
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ImportWizardView({ onSaveDraft, onReviewEntry, onGoToHistory }: Props) {
  const { t, locale } = useI18n();

  const [step, setStep] = useState<WizardStep>("type");
  const [entryType, setEntryType] = useState<EntryType>("image");
  const [visitId, setVisitId] = useState<string | null>(PRESET_VISITS[0].id);

  // Uploaded materials
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [transcript, setTranscript] = useState<UploadedJson<Transcript> | null>(null);
  const [customChecklist, setCustomChecklist] = useState<UploadedJson<Checklist> | null>(null);
  const [fileRows, setFileRows] = useState<UploadedFileItem[]>([]);
  const [dropOver, setDropOver] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Details
  const [title, setTitle] = useState(`${PRESET_VISITS[0].label} · ${PRESET_VISITS[0].customer}`);
  const [tags, setTags] = useState<string[]>(["PV", "Site Visit"]);
  const [tagInput, setTagInput] = useState("");
  const [language, setLanguage] = useState<"de" | "en">(locale);
  const [autoDetectLanguage, setAutoDetectLanguage] = useState(true);
  const [identifySpeakers, setIdentifySpeakers] = useState(true);
  const [notes, setNotes] = useState("");

  // Processing
  const [running, setRunning] = useState(false);
  const [stages, setStages] = useState<StageState[]>(PIPELINE_STAGES.map(() => "pending"));
  const [processError, setProcessError] = useState<string | null>(null);
  const [completedEntry, setCompletedEntry] = useState<Entry | null>(null);

  const steps: Array<{ id: WizardStep; label: string }> = [
    { id: "type", label: t("stepType") },
    { id: "upload", label: t("stepUpload") },
    { id: "details", label: t("stepDetails") },
    { id: "processing", label: t("stepProcessing") },
    { id: "review", label: t("stepReview") },
    { id: "done", label: t("stepDone") },
  ];
  const currentIdx = steps.findIndex((s) => s.id === step);

  // Simulated upload progress tick (TODO: replace with real multipart/chunked upload progress)
  useEffect(() => {
    const hasUploading = fileRows.some((f) => f.status === "uploading");
    if (!hasUploading) return;
    const id = setInterval(() => {
      setFileRows((prev) =>
        prev.map((row) => {
          if (row.status === "complete") return row;
          const next = Math.min(100, row.progress + 30);
          return { ...row, progress: next, status: next >= 100 ? "complete" : "uploading" };
        }),
      );
    }, 220);
    return () => clearInterval(id);
  }, [fileRows]);

  const ingestFiles = async (fileList: FileList | File[]) => {
    setDropError(null);
    const files = Array.from(fileList).filter((f) => !isJunk(f));
    const newPhotos: UploadedPhoto[] = [];
    const newRows: UploadedFileItem[] = [];

    for (const f of files) {
      const id = `${f.name}-${f.size}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      if (f.type.startsWith("image/") || /\.(jpe?g|png|heic|webp)$/i.test(f.name)) {
        newPhotos.push({ name: f.name, url: URL.createObjectURL(f), file: f });
        newRows.push({ id, name: f.name, size: f.size, kind: "image", progress: 40, status: "uploading" });
      } else if (f.name.toLowerCase().endsWith(".json")) {
        try {
          const data = JSON.parse(await f.text());
          if (data && Array.isArray(data.segments)) {
            setTranscript({ name: f.name, data });
            setVisitId(null);
            newRows.push({ id, name: f.name, size: f.size, kind: "json", progress: 40, status: "uploading" });
          } else if (data && Array.isArray(data.blocks)) {
            setCustomChecklist({ name: f.name, data });
            newRows.push({ id, name: f.name, size: f.size, kind: "json", progress: 40, status: "uploading" });
          } else {
            setDropError(`${f.name}: expected transcript (segments[]) or checklist (blocks[]).`);
          }
        } catch {
          setDropError(`${f.name}: invalid JSON.`);
        }
      } else if (f.type.startsWith("audio/") || /\.(mp3|wav|m4a|webm)$/i.test(f.name)) {
        newRows.push({ id, name: f.name, size: f.size, kind: "audio", progress: 40, status: "uploading" });
      } else {
        newRows.push({ id, name: f.name, size: f.size, kind: "other", progress: 40, status: "uploading" });
      }
    }

    if (newPhotos.length) setPhotos((prev) => [...prev, ...newPhotos]);
    if (newRows.length) setFileRows((prev) => [...prev, ...newRows]);
  };

  const removeFileRow = (row: UploadedFileItem) => {
    setFileRows((prev) => prev.filter((r) => r.id !== row.id));
    if (row.kind === "image") {
      setPhotos((prev) => prev.filter((p) => p.name !== row.name));
    }
  };

  const buildDraftEntry = (status: Entry["status"], result: CopilotRunResult | null): Entry => {
    const now = new Date().toISOString();
    const preset = PRESET_VISITS.find((v) => v.id === visitId);
    return {
      id: result?.runId ?? `entry-${Date.now()}`,
      title: title.trim() || preset?.label || "Untitled Site Visit",
      type: entryType,
      status,
      createdAt: now,
      updatedAt: now,
      tags,
      language,
      autoDetectLanguage,
      identifySpeakers,
      notes,
      owner: "Consultant",
      excerpt: notes.trim() || preset?.subtitle || `${fileRows.length} file(s)`,
      progress: status === "completed" ? 100 : status === "processing" ? 50 : 35,
      visitId,
      checklist: result?.checklistTemplate ?? customChecklist?.data ?? DEMO_CHECKLIST,
      runResult: result,
      itemsState: result?.items ?? {},
      signatures: {},
      lockedSegments: [],
    };
  };

  const runPipeline = async () => {
    setRunning(true);
    setProcessError(null);
    setStages(PIPELINE_STAGES.map((_, i) => (i === 0 ? "active" : "pending")));

    const preset = PRESET_VISITS.find((v) => v.id === visitId);
    const form = new FormData();
    if (visitId) form.append("visitId", visitId);
    form.append("checklist", JSON.stringify(customChecklist?.data ?? DEMO_CHECKLIST));
    const tData = transcript?.data ?? preset?.transcript;
    if (tData) form.append("transcript", JSON.stringify(tData));
    photos.forEach((p) => form.append("photos", p.file, p.name));

    // TODO: Per-file async job status does not exist; derive stage progress from the single POST /api/pipeline/run lifecycle.
    const req = callApi<unknown>("/api/pipeline/run", { method: "POST", body: form });

    for (let i = 1; i < PIPELINE_STAGES.length; i++) {
      await new Promise((r) => setTimeout(r, 550));
      setStages(PIPELINE_STAGES.map((_, j) => (j < i ? "done" : j === i ? "active" : "pending")));
    }

    const outcome = await req;
    let result: CopilotRunResult;
    if (outcome.kind === "ok" && isRunResult(outcome.data)) {
      result = outcome.data;
    } else {
      result = customChecklist
        ? mockResultForChecklist(customChecklist.data)
        : mockResultForVisit(visitId ?? "visit-1");
      if (photos.length) {
        result = {
          ...result,
          unassignedPhotos: [
            ...photos.map((p) => ({ fileUrl: p.url, fileName: p.name, caption: p.name })),
            ...result.unassignedPhotos,
          ],
        };
      }
      if (outcome.kind === "error") {
        setProcessError(outcome.message);
      }
    }

    setStages(PIPELINE_STAGES.map(() => "done"));
    setRunning(false);
    const entry = buildDraftEntry("draft", result);
    setCompletedEntry(entry);
    onSaveDraft(entry);
    setStep("done");
  };

  const handleNext = () => {
    if (step === "type") setStep("upload");
    else if (step === "upload") setStep("details");
    else if (step === "details") {
      setStep("processing");
      void runPipeline();
    } else if (step === "processing" && completedEntry) {
      onReviewEntry(completedEntry);
    }
  };

  const handleBack = () => {
    if (step === "upload") setStep("type");
    else if (step === "details") setStep("upload");
    else if (step === "processing" && !running) setStep("details");
  };

  const typeCards: Array<{ id: EntryType; label: string; desc: string; Icon: typeof ImageIcon }> = [
    { id: "image", label: t("typeImage"), desc: t("typeImageDesc"), Icon: ImageIcon },
    { id: "audio", label: t("typeAudio"), desc: t("typeAudioDesc"), Icon: Mic },
    { id: "transcript", label: t("typeTranscript"), desc: t("typeTranscriptDesc"), Icon: FileText },
    { id: "notes", label: t("typeNotes"), desc: t("typeNotesDesc"), Icon: StickyNote },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-20 sm:pb-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[var(--text-secondary)]">{t("importBreadcrumb")}</p>
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-[28px]">
            {t("importTitle")}
          </h1>
        </div>
        {step !== "done" && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="focus-mono inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <Plus className="h-3.5 w-3.5" /> {t("addMoreFiles")}
          </button>
        )}
      </div>

      {/* Responsive Stepper */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 sm:rounded-full sm:px-5 sm:py-3">
        {/* Mobile compact stepper */}
        <div className="space-y-2 lg:hidden">
          <div className="flex items-center justify-between text-xs font-medium">
            <span className="text-[var(--text-primary)]">
              {t("stepLabel")} {currentIdx + 1} {t("stepOf")} {steps.length}
            </span>
            <span className="text-[var(--text-secondary)]">{steps[currentIdx]?.label}</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
            <div
              className="h-full rounded-full bg-[var(--accent-bg)] transition-all duration-200"
              style={{ width: `${((currentIdx + 1) / steps.length) * 100}%` }}
            />
          </div>
        </div>

        {/* Desktop full stepper */}
        <ol className="hidden items-center justify-between gap-2 lg:flex">
          {steps.map((s, idx) => {
            const done = idx < currentIdx || step === "done";
            const current = idx === currentIdx && step !== "done";
            return (
              <li key={s.id} className="flex items-center gap-2">
                <span
                  className={cn(
                    "flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold transition-colors",
                    done
                      ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : current
                      ? "border-2 border-[var(--accent-bg)] text-[var(--text-primary)]"
                      : "bg-[var(--bg-subtle)] text-[var(--text-tertiary)]",
                  )}
                >
                  {done ? <Check className="h-3.5 w-3.5" strokeWidth={2.5} /> : idx + 1}
                </span>
                <span
                  className={cn(
                    "text-xs font-medium",
                    done || current ? "text-[var(--text-primary)]" : "text-[var(--text-tertiary)]",
                  )}
                >
                  {s.label}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Centered Wizard Card */}
      <div
        className="mx-auto max-w-2xl overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
        style={{ boxShadow: "var(--shadow-soft)" }}
      >
        <div className="p-5 sm:p-7">
          {step === "type" && (
            <div className="space-y-6">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">{t("chooseTypeTitle")}</h2>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">{t("chooseTypeSub")}</p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {typeCards.map(({ id, label, desc, Icon }) => {
                  const selected = entryType === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setEntryType(id)}
                      className={cn(
                        "focus-mono relative flex items-start gap-3.5 rounded-2xl border p-4 text-left transition-all",
                        selected
                          ? "border-[var(--text-primary)] bg-[var(--bg-subtle)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]",
                      )}
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-track)] text-[var(--text-primary)]">
                        <Icon className="h-[18px] w-[18px]" strokeWidth={1.6} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[var(--text-primary)]">{label}</p>
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{desc}</p>
                      </div>
                      {selected && (
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-bg)] text-[var(--accent-fg)]">
                          <Check className="h-3 w-3" strokeWidth={2.5} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-5">
                <p className="text-xs font-medium text-[var(--text-secondary)]">{t("demoPresetsLabel")}</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {PRESET_VISITS.map((v) => {
                    const active = visitId === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          setVisitId(v.id);
                          setTranscript(null);
                          setTitle(`${v.label} · ${v.customer}`);
                        }}
                        className={cn(
                          "rounded-xl border px-3 py-2.5 text-left transition-colors",
                          active
                            ? "border-[var(--text-primary)] bg-[var(--bg-subtle)]"
                            : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]",
                        )}
                      >
                        <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{v.label}</p>
                        <p className="truncate text-[11px] text-[var(--text-secondary)]">{v.customer}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === "upload" && (
            <div className="space-y-5">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">{t("uploadTitle")}</h2>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">{t("uploadSub")}</p>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropOver(true);
                }}
                onDragLeave={() => setDropOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDropOver(false);
                  void ingestFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={cn(
                  "cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition-colors",
                  dropOver
                    ? "border-[var(--text-primary)] bg-[var(--bg-subtle)]"
                    : "border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:border-[var(--text-primary)]",
                )}
              >
                <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--bg-surface)] text-[var(--text-primary)] ring-1 ring-[var(--border-subtle)]">
                  <Upload className="h-5 w-5" strokeWidth={1.6} />
                </div>
                <p className="text-sm font-medium text-[var(--text-primary)]">{t("dropHere")}</p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">{t("dropFormats")}</p>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,audio/*,.json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) void ingestFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
              </div>

              {dropError && (
                <p
                  role="alert"
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium"
                  style={{ backgroundColor: "var(--status-danger-bg)", color: "var(--status-danger-fg)" }}
                >
                  <AlertCircle className="h-4 w-4 shrink-0" /> {dropError}
                </p>
              )}

              <div className="space-y-2">
                <p className="text-xs font-medium text-[var(--text-secondary)]">
                  {t("uploadedFiles")} ({fileRows.length})
                </p>
                {fileRows.length === 0 ? (
                  <p className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-3 text-xs text-[var(--text-secondary)]">
                    {t("noFilesYet")}
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                    {fileRows.map((row) => (
                      <li key={row.id} className="flex items-center gap-3 p-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                          {row.kind === "image" ? (
                            <ImageIcon className="h-4 w-4" />
                          ) : row.kind === "audio" ? (
                            <Mic className="h-4 w-4" />
                          ) : (
                            <FileJson className="h-4 w-4" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-medium text-[var(--text-primary)]">{row.name}</p>
                            <span className="shrink-0 text-[11px] text-[var(--text-secondary)]">
                              {row.status === "complete" ? t("uploadComplete") : `${t("uploadingPct")} ${row.progress}%`}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center gap-2">
                            <div className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--border-subtle)]">
                              <div
                                className="h-full rounded-full bg-[var(--accent-bg)] transition-all"
                                style={{ width: `${row.progress}%` }}
                              />
                            </div>
                            <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-tertiary)]">
                              {formatBytes(row.size)}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeFileRow(row)}
                          aria-label={`Remove ${row.name}`}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {step === "details" && (
            <div className="space-y-5">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">{t("detailsTitle")}</h2>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">{t("detailsSub")}</p>
              </div>

              {/* iOS Grouped Inset List */}
              <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <div className="p-4">
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    {t("titleField")}
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={t("titlePlaceholder")}
                      className="focus-mono mt-1.5 h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 text-base text-[var(--text-primary)] sm:h-10 sm:text-sm"
                    />
                  </label>
                </div>

                <div className="p-4">
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    {t("tagsField")}
                    <input
                      type="text"
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && tagInput.trim()) {
                          e.preventDefault();
                          const next = tagInput.trim();
                          if (!tags.includes(next)) setTags((prev) => [...prev, next]);
                          setTagInput("");
                        }
                      }}
                      placeholder={t("tagsPlaceholder")}
                      className="focus-mono mt-1.5 h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 text-base text-[var(--text-primary)] sm:h-10 sm:text-sm"
                    />
                  </label>
                  {tags.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {tags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)]"
                        >
                          {tag}
                          <button
                            type="button"
                            onClick={() => setTags((prev) => prev.filter((x) => x !== tag))}
                            aria-label={`Remove ${tag}`}
                            className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-4 p-4">
                  <span className="text-sm font-medium text-[var(--text-primary)]">{t("languageField")}</span>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as "de" | "en")}
                    className="focus-mono h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 text-sm text-[var(--text-primary)]"
                  >
                    <option value="de">Deutsch</option>
                    <option value="en">English</option>
                  </select>
                </div>

                <IosSwitchRow
                  label={t("autoDetectLabel")}
                  checked={autoDetectLanguage}
                  onChange={setAutoDetectLanguage}
                />
                <IosSwitchRow
                  label={t("identifySpeakersLabel")}
                  checked={identifySpeakers}
                  onChange={setIdentifySpeakers}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  {t("notesCard")}
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={t("notesPlaceholder")}
                    className="focus-mono mt-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 text-base text-[var(--text-primary)] sm:text-sm"
                  />
                </label>
              </div>
            </div>
          )}

          {step === "processing" && (
            <div className="space-y-5">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">{t("processingTitle")}</h2>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">{t("processingSub")}</p>
              </div>

              <ol className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                {PIPELINE_STAGES.map((st, idx) => {
                  const state = stages[idx];
                  return (
                    <li key={st.id} className="flex items-center justify-between gap-3 p-3.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={cn(
                            "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                            state === "done"
                              ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                              : state === "active"
                              ? "border-2 border-[var(--accent-bg)] text-[var(--text-primary)]"
                              : "bg-[var(--bg-subtle)] text-[var(--text-tertiary)]",
                          )}
                        >
                          {state === "done" ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : state === "active" ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            idx + 1
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[var(--text-primary)]">{st.label}</p>
                          <p className="truncate text-xs text-[var(--text-secondary)]">{st.detail}</p>
                        </div>
                      </div>
                      <span
                        className="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                        style={
                          state === "done"
                            ? { backgroundColor: "var(--status-success-bg)", color: "var(--status-success-fg)" }
                            : state === "active"
                            ? { backgroundColor: "var(--status-warning-bg)", color: "var(--status-warning-fg)" }
                            : { backgroundColor: "var(--status-neutral-bg)", color: "var(--status-neutral-fg)" }
                        }
                      >
                        {state === "done"
                          ? t("statusDone")
                          : state === "active"
                          ? t("statusProcessing")
                          : t("statusQueued")}
                      </span>
                    </li>
                  );
                })}
              </ol>

              {processError && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-3 rounded-xl p-3 text-xs font-medium"
                  style={{ backgroundColor: "var(--status-danger-bg)", color: "var(--status-danger-fg)" }}
                >
                  <span>{processError}</span>
                  <button
                    type="button"
                    onClick={runPipeline}
                    className="inline-flex items-center gap-1 rounded-lg bg-white/20 px-2.5 py-1 font-semibold"
                  >
                    <RefreshCw className="h-3 w-3" /> {t("retry")}
                  </button>
                </div>
              )}
            </div>
          )}

          {step === "done" && completedEntry && (
            <div className="space-y-5 py-4 text-center">
              <div
                className="mx-auto flex h-14 w-14 items-center justify-center rounded-full"
                style={{ backgroundColor: "var(--status-success-bg)", color: "var(--status-success-fg)" }}
              >
                <Check className="h-7 w-7" strokeWidth={2.5} />
              </div>
              <div>
                <h2 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">{t("doneTitle")}</h2>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">{t("doneSub")}</p>
              </div>
              <div className="flex flex-col justify-center gap-2.5 pt-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => onReviewEntry(completedEntry)}
                  className="focus-mono h-11 rounded-xl bg-[var(--accent-bg)] px-5 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] sm:h-10"
                >
                  {t("viewEntry")}
                </button>
                <button
                  type="button"
                  onClick={onGoToHistory}
                  className="focus-mono h-11 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] sm:h-10"
                >
                  {t("goToHistory")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStep("type");
                    setFileRows([]);
                    setPhotos([]);
                    setCompletedEntry(null);
                    setStages(PIPELINE_STAGES.map(() => "pending"));
                  }}
                  className="focus-mono h-11 rounded-xl px-4 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] sm:h-10"
                >
                  {t("addAnother")}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Sticky/Bottom Wizard Controls */}
        {step !== "done" && (
          <div
            className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] px-4 py-3 backdrop-blur-xl sm:static sm:bg-[var(--bg-subtle)] sm:px-7 sm:py-4"
            style={{
              backgroundColor: "var(--bar-translucent)",
              paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
            }}
          >
            <button
              type="button"
              onClick={() => {
                const draft = buildDraftEntry("draft", completedEntry?.runResult ?? null);
                onSaveDraft(draft);
                onGoToHistory();
              }}
              className="focus-mono h-11 rounded-xl px-3 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] sm:h-10"
            >
              {t("saveDraft")}
            </button>

            <div className="flex items-center gap-2">
              {step !== "type" && (
                <button
                  type="button"
                  disabled={running}
                  onClick={handleBack}
                  className="focus-mono h-11 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50 sm:h-10"
                >
                  {t("back")}
                </button>
              )}
              <button
                type="button"
                disabled={running}
                onClick={handleNext}
                className="focus-mono inline-flex h-11 items-center gap-2 rounded-xl bg-[var(--accent-bg)] px-5 text-sm font-medium text-[var(--accent-fg)] transition-all hover:bg-[var(--accent-hover)] active:scale-[0.98] disabled:opacity-50 sm:h-10"
              >
                {running && <Loader2 className="h-4 w-4 animate-spin" />}
                {t("next")}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Reusable Import File Modal (bottom sheet on mobile, centered dialog on desktop) */}
      {modalOpen && (
        <ImportFileModal
          onClose={() => setModalOpen(false)}
          onImport={(files) => {
            void ingestFiles(files);
            setModalOpen(false);
          }}
        />
      )}
    </div>
  );
}

function IosSwitchRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 p-4">
      <span className="text-sm font-medium text-[var(--text-primary)]">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-200",
          checked ? "bg-[var(--accent-bg)]" : "bg-[var(--border-strong)]",
        )}
      >
        <span
          className={cn(
            "h-6 w-6 rounded-full bg-[var(--bg-surface)] shadow-sm transition-transform duration-200",
            checked ? "translate-x-5" : "translate-x-0",
          )}
        />
      </button>
    </div>
  );
}

export function ImportFileModal({
  onClose,
  onImport,
}: {
  onClose: () => void;
  onImport: (files: FileList | File[]) => void;
}) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<File[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t("uploadTitle")}
      onClick={onClose}
    >
      <div
        className="w-full rounded-t-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl sm:max-w-lg sm:rounded-3xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--border-strong)] sm:hidden" />
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">{t("uploadTitle")}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          onClick={() => inputRef.current?.click()}
          className="mt-4 cursor-pointer rounded-2xl border-2 border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] p-6 text-center hover:border-[var(--text-primary)]"
        >
          <Upload className="mx-auto mb-2 h-6 w-6 text-[var(--text-secondary)]" />
          <p className="text-sm font-medium text-[var(--text-primary)]">{t("dropHere")}</p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">{t("dropFormats")}</p>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept="image/*,audio/*,.json,application/json"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) setSelected(Array.from(e.target.files).filter((f) => !isJunk(f)));
            }}
          />
        </div>

        {selected.length > 0 && (
          <p className="mt-3 text-xs text-[var(--text-secondary)]">
            {selected.length} file(s) selected
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-primary)] sm:h-10"
          >
            {t("cancel")}
          </button>
          <button
            type="button"
            disabled={selected.length === 0}
            onClick={() => onImport(selected)}
            className="h-11 rounded-xl bg-[var(--accent-bg)] px-5 text-sm font-medium text-[var(--accent-fg)] disabled:opacity-40 sm:h-10"
          >
            {t("importFilesBtn")}
          </button>
        </div>
      </div>
    </div>
  );
}
