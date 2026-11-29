"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, AudioLines, Check, ChevronLeft, ChevronRight, FileJson, Images, ListChecks, Loader2, MessageSquareText, Mic, Sparkles, Upload, X } from "lucide-react";
import { PipelineProgress } from "./PipelineProgress";
import { callApi, postJson } from "./api";
import { formatDuration } from "./audio";
import { useI18n } from "./i18n";
import { cn } from "@/lib/utils";
import type { MessageKey } from "@/i18n/dictionary";
import type { ChecklistOption, Transcript, TranscriptionDetail, TranscriptionSummary } from "@/lib/reportTypes";
import { formatDate } from "@/lib/format";

type Photo = { file: File; url: string; name: string };

const STEPS: { label: MessageKey; Icon: typeof Images }[] = [
  { label: "steps.conversation", Icon: MessageSquareText },
  { label: "steps.photos", Icon: Images },
  { label: "steps.checklist", Icon: ListChecks },
  { label: "steps.generate", Icon: Sparkles },
];

const isJunk = (f: File) => {
  const p = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
  return p.includes("__MACOSX/") || f.name.startsWith("._");
};
const isImage = (f: File) => /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name);

export function NewVisitStepper({ initialTranscriptionId }: { initialTranscriptionId?: string }) {
  const router = useRouter();
  const { t, formatDate: formatDateUi } = useI18n();
  const [step, setStep] = useState(0);
  const [transcript, setTranscript] = useState<{ name: string; data: Transcript; savedId?: string } | null>(null);
  const [saved, setSaved] = useState<TranscriptionSummary[] | null>(null);
  const [savedError, setSavedError] = useState(false);
  const [loadingSavedId, setLoadingSavedId] = useState<string | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [checklists, setChecklists] = useState<ChecklistOption[] | null>(null);
  const [checklistId, setChecklistId] = useState("default");
  // The default report name is data sent to the server, so it is not translated.
  const [title, setTitle] = useState(() => `Site visit ${formatDate(Date.now())}`);
  const [titleTouched, setTitleTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<"idle" | "uploading" | "generating" | "done" | "failed">("idle");

  const photosRef = useRef(photos);
  photosRef.current = photos;
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  const loadChecklists = async () => {
    const r = await callApi<{ checklists: ChecklistOption[] }>("/api/checklists");
    if (r.kind === "ok") setChecklists(r.data.checklists);
    else setError(t("new.err.loadChecklists"));
  };
  useEffect(() => {
    loadChecklists();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------------ saved transcriptions

  const pickSaved = async (id: string) => {
    setError(null);
    setLoadingSavedId(id);
    const r = await callApi<{ transcription: TranscriptionDetail }>(`/api/transcriptions/${id}`);
    setLoadingSavedId(null);
    if (r.kind !== "ok") return setError(r.kind === "error" ? r.message : t("new.saved.err"));
    const tr = r.data.transcription;
    setTranscript({ name: tr.title, data: tr.transcript, savedId: tr.id });
    // Name the report after the recording unless the user already typed a name.
    if (!titleTouched) setTitle(tr.title);
  };

  useEffect(() => {
    callApi<{ transcriptions: TranscriptionSummary[] }>("/api/transcriptions").then((r) => {
      if (r.kind === "ok") setSaved(r.data.transcriptions);
      else setSavedError(true);
    });
    if (initialTranscriptionId) void pickSaved(initialTranscriptionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------------ inputs

  const readTranscript = async (file: File) => {
    setError(null);
    try {
      const data = JSON.parse(await file.text());
      if (!data || !Array.isArray(data.segments) || !data.segments.every((s: unknown) => s && typeof s === "object" && "text" in s && "speaker" in s)) {
        return setError(t("new.err.transcriptShape", { name: file.name }));
      }
      setTranscript({ name: file.name, data });
    } catch {
      setError(t("new.err.invalidJson", { name: file.name }));
    }
  };

  const addPhotos = (files: FileList | File[]) => {
    setError(null);
    const list = Array.from(files).filter((f) => !isJunk(f));
    const bad = list.filter((f) => !isImage(f));
    if (bad.length) setError(t("new.err.skippedType", { n: bad.length }));
    const big = list.filter((f) => isImage(f) && f.size > 15 * 1024 * 1024);
    if (big.length) setError(t("new.err.skippedSize", { n: big.length }));
    const ok = list.filter((f) => isImage(f) && f.size <= 15 * 1024 * 1024);
    setPhotos((prev) => [...prev, ...ok.map((file) => ({ file, name: file.name, url: URL.createObjectURL(file) }))].slice(0, 80));
  };

  const removePhoto = (url: string) => {
    URL.revokeObjectURL(url);
    setPhotos((prev) => prev.filter((p) => p.url !== url));
  };

  const importChecklist = async (file: File) => {
    setError(null);
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      return setError(t("new.err.invalidJson", { name: file.name }));
    }
    const name = (data && typeof data === "object" && "name" in data && typeof data.name === "string" && data.name) || file.name.replace(/\.json$/i, "");
    const r = await postJson<{ id: string }>("/api/checklists", { name, checklist: data });
    if (r.kind !== "ok") return setError(r.kind === "error" ? r.message : t("new.err.saveChecklist"));
    await loadChecklists();
    setChecklistId(r.data.id);
  };

  // ------------------------------------------------------------------ generate

  const hasInput = !!transcript || photos.length > 0;

  const generate = async () => {
    if (!hasInput) return setError(t("new.err.noInput"));
    if (!title.trim()) return setError(t("new.err.noTitle"));
    setError(null);
    setPhase("uploading");
    const form = new FormData();
    form.append("title", title.trim());
    form.append("checklistId", checklistId);
    if (transcript) form.append("transcript", JSON.stringify(transcript.data));
    photos.forEach((p) => form.append("photos", p.file, p.name));

    const created = await callApi<{ id: string }>("/api/reports", { method: "POST", body: form });
    if (created.kind !== "ok") {
      setPhase("idle");
      return setError(created.kind === "error" ? created.message : t("common.serverUnreachable"));
    }
    setPhase("generating");
    const run = await callApi<{ ok: true }>(`/api/reports/${created.data.id}/generate`, { method: "POST" });
    setPhase(run.kind === "ok" ? "done" : "failed");
    // The draft is saved either way; the review page shows the result or the error with a retry button.
    router.push(`/reports/${created.data.id}`);
  };

  const busy = phase !== "idle";

  // ------------------------------------------------------------------ render

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-6 pb-28 sm:px-6 sm:py-8 sm:pb-8">
      <h1 className="text-2xl font-semibold tracking-tight">{t("new.title")}</h1>
      <p className="mt-1 text-sm text-fg-2">{t("new.intro")}</p>

      {/* Stepper */}
      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between text-xs text-fg-2 sm:hidden">
          <span className="font-medium">{t("new.stepOf", { n: step + 1, total: STEPS.length })}</span>
          <span>{t(STEPS[step].label)}</span>
        </div>
        <div className="mb-3 h-1 overflow-hidden rounded-full bg-track sm:hidden">
          <div className="h-full rounded-full bg-bar transition-all duration-200" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
        </div>
        <ol className="grid grid-cols-4 gap-1 rounded-2xl bg-segment p-1">
          {STEPS.map(({ label, Icon }, i) => (
            <li key={label} className="min-w-0">
              <button
                type="button"
                disabled={busy}
                onClick={() => setStep(i)}
                aria-current={i === step ? "step" : undefined}
                className={cn(
                  "flex h-10 w-full items-center justify-center gap-2 rounded-xl px-2 text-xs font-medium transition duration-150 disabled:cursor-not-allowed sm:justify-start sm:px-3",
                  i === step ? "bg-surface text-fg shadow-card" : "text-fg-2 hover:text-fg",
                )}
              >
                <span
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold",
                    i < step ? "bg-btn text-btn-fg" : i === step ? "border border-fg text-fg" : "border border-line-strong text-fg-3",
                  )}
                >
                  {i < step ? <Check className="h-3 w-3" strokeWidth={2.5} /> : i + 1}
                </span>
                <Icon className="hidden h-3.5 w-3.5 shrink-0 lg:block" strokeWidth={1.6} />
                <span className="hidden truncate sm:inline">{t(label)}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>

      <section className="card mt-4 p-5 sm:p-6">
        {step === 0 && (
          <div>
            <h2 className="text-base font-semibold tracking-tight">{t("new.conv.title")}</h2>
            <p className="mt-0.5 text-sm text-fg-2">{t("new.conv.text")}</p>

            {transcript ? (
              <FileRow
                icon={transcript.savedId ? <AudioLines className="h-4 w-4" strokeWidth={1.6} /> : <FileJson className="h-4 w-4" strokeWidth={1.6} />}
                label={t("new.transcript.loaded", { name: transcript.name, n: transcript.data.segments.length })}
                removeLabel={t("common.remove")}
                onClear={() => setTranscript(null)}
              />
            ) : (
              <div className="mt-5 space-y-6">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">{t("new.saved.title")}</h3>
                    <Link href="/transcriptions" className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-2 underline decoration-line-strong underline-offset-2 hover:text-fg">
                      <Mic className="h-3.5 w-3.5" strokeWidth={1.8} /> {t("new.saved.record")}
                    </Link>
                  </div>
                  {savedError ? (
                    <p className="mt-2 text-sm text-bad">{t("new.saved.err")}</p>
                  ) : !saved ? (
                    <p className="mt-3 flex items-center gap-2 text-sm text-fg-2">
                      <Loader2 className="h-4 w-4 animate-spin" /> {t("new.saved.loading")}
                    </p>
                  ) : saved.length === 0 ? (
                    <p className="mt-2 rounded-xl border border-dashed border-line-strong px-4 py-4 text-center text-sm text-fg-2">{t("new.saved.empty")}</p>
                  ) : (
                    <ul className="mt-2 max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line">
                      {saved.map((s) => (
                        <li key={s.id}>
                          <button
                            type="button"
                            onClick={() => pickSaved(s.id)}
                            disabled={loadingSavedId !== null}
                            className="flex w-full items-center gap-3 bg-surface px-4 py-3 text-left transition hover:bg-subtle disabled:opacity-60"
                          >
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-subtle">
                              {loadingSavedId === s.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <AudioLines className="h-4 w-4" strokeWidth={1.6} />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">{s.title}</span>
                              <span className="block truncate text-xs text-fg-2">
                                {t("new.saved.meta", { date: formatDateUi(s.createdAt), duration: formatDuration(s.durationMs), n: s.segmentCount })}
                              </span>
                            </span>
                            <ChevronRight className="h-4 w-4 shrink-0 text-fg-3" strokeWidth={1.8} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="flex items-center gap-3 text-[11px] font-semibold tracking-wider text-fg-3 uppercase">
                  <span className="h-px flex-1 bg-line" /> {t("new.or")} <span className="h-px flex-1 bg-line" />
                </div>

                <div>
                  <h3 className="text-sm font-semibold">{t("new.transcript.title")}</h3>
                  <p className="mt-0.5 text-xs text-fg-2">{t("new.transcript.text")}</p>
                  <DropZone accept=".json,application/json" text={t("new.transcript.drop")} onFiles={(f) => f[0] && readTranscript(f[0])} />
                </div>
              </div>
            )}
          </div>
        )}

        {step === 1 && (
          <div>
            <h2 className="text-base font-semibold tracking-tight">{t("new.photos.title")}</h2>
            <p className="mt-0.5 text-sm text-fg-2">{t("new.photos.text")}</p>
            <DropZone accept="image/*,.heic,.heif" multiple text={t("new.photos.drop")} onFiles={addPhotos} />
            {photos.length > 0 && (
              <>
                <p className="mt-4 text-xs font-medium text-fg-2">{t("new.photos.count", { n: photos.length })}</p>
                <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {photos.map((p) => (
                    <div key={p.url} className="group relative aspect-square overflow-hidden rounded-xl bg-subtle">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.url} alt={p.name} className="h-full w-full object-cover" />
                      <button
                        type="button"
                        aria-label={t("new.photos.remove", { name: p.name })}
                        onClick={() => removePhoto(p.url)}
                        className="absolute top-1.5 right-1.5 rounded-full bg-black/60 p-1 text-white backdrop-blur transition sm:opacity-0 sm:group-hover:opacity-100"
                      >
                        <X className="h-3 w-3" strokeWidth={2} />
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {step === 2 && (
          <div>
            <h2 className="text-base font-semibold tracking-tight">{t("new.checklist.title")}</h2>
            <p className="mt-0.5 text-sm text-fg-2">{t("new.checklist.text")}</p>
            {!checklists ? (
              <p className="mt-4 flex items-center gap-2 text-sm text-fg-2">
                <Loader2 className="h-4 w-4 animate-spin" /> {t("new.checklist.loading")}
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line">
                {checklists.map((c) => (
                  <li key={c.id}>
                    <label className={cn("flex cursor-pointer items-center gap-3 px-4 py-3 transition", checklistId === c.id ? "bg-subtle" : "bg-surface hover:bg-subtle")}>
                      <input type="radio" name="checklist" checked={checklistId === c.id} onChange={() => setChecklistId(c.id)} className="h-4 w-4 accent-current text-fg" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{c.name}</span>
                        <span className="text-xs text-fg-2">
                          {c.builtIn ? t("new.checklist.standard") : t("new.checklist.imported", { date: formatDateUi(c.createdAt ?? 0) })} · {t("new.checklist.blocks", { n: c.blocks })}
                        </span>
                      </span>
                      {checklistId === c.id && <Check className="h-4 w-4 shrink-0 text-fg" strokeWidth={2} />}
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <DropZone accept=".json,application/json" text={t("new.checklist.import")} onFiles={(f) => f[0] && importChecklist(f[0])} />
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <label className="block text-sm font-medium">
              {t("new.reportName")}
              <input
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setTitleTouched(true);
                }}
                maxLength={200}
                disabled={busy}
                placeholder={t("new.reportName.placeholder")}
                className="field mt-1.5 h-11 sm:h-10"
              />
            </label>
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line text-sm">
              <Summary ok={!!transcript} text={transcript ? t("new.summary.transcript", { name: transcript.name }) : t("new.summary.noTranscript")} />
              <Summary ok={photos.length > 0} text={t("new.summary.photos", { n: photos.length })} />
              <Summary ok text={t("new.summary.checklist", { name: checklists?.find((c) => c.id === checklistId)?.name ?? "…" })} />
            </ul>
            {busy ? (
              <div className="rounded-2xl bg-subtle p-4">
                <p className="mb-4 flex items-center gap-2 text-sm font-medium">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {phase === "uploading" ? t("new.uploading") : phase === "generating" ? t("new.generating") : t("new.opening")}
                </p>
                <PipelineProgress running={phase === "generating"} finished={phase === "done"} failed={phase === "failed"} />
              </div>
            ) : (
              <button type="button" onClick={generate} disabled={!hasInput} className="btn-primary h-12 w-full text-base sm:h-11 sm:text-sm">
                <Sparkles className="h-4 w-4" strokeWidth={1.8} /> {t("new.generate")}
              </button>
            )}
          </div>
        )}

        <div aria-live="polite">
          {error && (
            <p className="mt-4 flex items-start gap-2 rounded-xl bg-bad-bg px-3.5 py-2.5 text-sm text-bad">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.8} /> {error}
            </p>
          )}
        </div>
      </section>

      {/* Back / Next: sticky translucent bar on mobile, inline on sm+ */}
      <div className="fixed inset-x-0 bottom-0 z-20 flex justify-between gap-3 border-t border-line bg-glass px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xl sm:static sm:mt-4 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
        <button type="button" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0 || busy} className="btn-secondary h-11 sm:h-10">
          <ChevronLeft className="h-4 w-4" strokeWidth={1.8} /> {t("common.back")}
        </button>
        {step < STEPS.length - 1 && (
          <button type="button" onClick={() => setStep((s) => s + 1)} className="btn-primary h-11 sm:h-10">
            {t("common.next")} <ChevronRight className="h-4 w-4" strokeWidth={1.8} />
          </button>
        )}
      </div>
    </main>
  );
}

function DropZone({ accept, multiple, text, onFiles }: { accept: string; multiple?: boolean; text: string; onFiles: (f: File[]) => void }) {
  const [over, setOver] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onFiles(Array.from(e.dataTransfer.files));
      }}
      onClick={() => ref.current?.click()}
      className={cn(
        "mt-3 cursor-pointer rounded-2xl border-2 border-dashed px-4 py-8 text-center transition duration-150",
        over ? "border-fg bg-subtle" : "border-line-strong hover:border-fg-3 hover:bg-subtle",
      )}
    >
      <span className="icon-tile mx-auto mb-2">
        <Upload className="h-5 w-5" strokeWidth={1.6} />
      </span>
      <p className="text-sm font-medium">{text}</p>
      <input
        ref={ref}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          if (e.target.files) onFiles(Array.from(e.target.files));
          e.target.value = "";
        }}
      />
    </div>
  );
}

function FileRow({ icon, label, removeLabel, onClear }: { icon: React.ReactNode; label: string; removeLabel: string; onClear: () => void }) {
  return (
    <div className="mt-3 flex items-center gap-3 rounded-xl border border-line bg-subtle px-3 py-2.5 text-sm">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="inline-flex items-center gap-1 rounded-full bg-ok-bg px-2 py-0.5 text-[11px] font-medium text-ok">
        <Check className="h-3 w-3" strokeWidth={2.5} />
      </span>
      <button type="button" aria-label={removeLabel} onClick={onClear} className="rounded-lg p-1 text-fg-3 transition hover:bg-surface hover:text-fg">
        <X className="h-4 w-4" strokeWidth={1.8} />
      </button>
    </div>
  );
}

function Summary({ ok, text }: { ok: boolean; text: string }) {
  return (
    <li className={cn("flex items-center gap-2.5 bg-surface px-4 py-2.5", !ok && "text-fg-3")}>
      {ok ? <Check className="h-4 w-4 shrink-0 text-ok" strokeWidth={2} /> : <X className="h-4 w-4 shrink-0" strokeWidth={1.8} />}
      <span className="min-w-0 truncate">{text}</span>
    </li>
  );
}
