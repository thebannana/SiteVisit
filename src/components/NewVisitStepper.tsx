"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, ChevronLeft, ChevronRight, FileJson, Images, ListChecks, Loader2, MessageSquareText, Mic, Sparkles, Upload, X } from "lucide-react";
import VoiceCopilotWidget from "./VoiceCopilotWidget";
import { PipelineProgress } from "./PipelineProgress";
import { callApi, postJson } from "./api";
import { cn } from "@/lib/utils";
import type { ChecklistOption, Transcript, VoiceNote } from "@/lib/reportTypes";
import { formatDate } from "@/lib/format";

type Photo = { file: File; url: string; name: string };

const STEPS = [
  { label: "Conversation", Icon: MessageSquareText },
  { label: "Photos", Icon: Images },
  { label: "Checklist", Icon: ListChecks },
  { label: "Generate", Icon: Sparkles },
] as const;

const isJunk = (f: File) => {
  const p = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
  return p.includes("__MACOSX/") || f.name.startsWith("._");
};
const isImage = (f: File) => /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name);

export function NewVisitStepper() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [transcript, setTranscript] = useState<{ name: string; data: Transcript } | null>(null);
  const [voiceNotes, setVoiceNotes] = useState<VoiceNote[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [checklists, setChecklists] = useState<ChecklistOption[] | null>(null);
  const [checklistId, setChecklistId] = useState("default");
  const [title, setTitle] = useState(() => `Site visit ${formatDate(Date.now())}`);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<"idle" | "uploading" | "generating" | "done" | "failed">("idle");

  const photosRef = useRef(photos);
  photosRef.current = photos;
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  const loadChecklists = async () => {
    const r = await callApi<{ checklists: ChecklistOption[] }>("/api/checklists");
    if (r.kind === "ok") setChecklists(r.data.checklists);
    else setError("Could not load the saved checklists.");
  };
  useEffect(() => {
    loadChecklists();
  }, []);

  // ------------------------------------------------------------------ inputs

  const readTranscript = async (file: File) => {
    setError(null);
    try {
      const data = JSON.parse(await file.text());
      if (!data || !Array.isArray(data.segments) || !data.segments.every((s: unknown) => s && typeof s === "object" && "text" in s && "speaker" in s)) {
        return setError(`${file.name}: a transcript needs "segments" with speaker, text and timeSeconds.`);
      }
      setTranscript({ name: file.name, data });
    } catch {
      setError(`${file.name} is not valid JSON.`);
    }
  };

  const addPhotos = (files: FileList | File[]) => {
    setError(null);
    const list = Array.from(files).filter((f) => !isJunk(f));
    const bad = list.filter((f) => !isImage(f));
    if (bad.length) setError(`Skipped ${bad.length} file(s) that are not JPG, PNG, WEBP or HEIC.`);
    const big = list.filter((f) => isImage(f) && f.size > 15 * 1024 * 1024);
    if (big.length) setError(`Skipped ${big.length} photo(s) larger than 15 MB.`);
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
      return setError(`${file.name} is not valid JSON.`);
    }
    const name = (data && typeof data === "object" && "name" in data && typeof data.name === "string" && data.name) || file.name.replace(/\.json$/i, "");
    const r = await postJson<{ id: string }>("/api/checklists", { name, checklist: data });
    if (r.kind !== "ok") return setError(r.kind === "error" ? r.message : "Could not save the checklist.");
    await loadChecklists();
    setChecklistId(r.data.id);
  };

  // ------------------------------------------------------------------ generate

  const hasInput = !!transcript || voiceNotes.length > 0 || photos.length > 0;

  const generate = async () => {
    if (!hasInput) return setError("Add a transcript, a recording or at least one photo first.");
    if (!title.trim()) return setError("Give the report a name.");
    setError(null);
    setPhase("uploading");
    const form = new FormData();
    form.append("title", title.trim());
    form.append("checklistId", checklistId);
    if (transcript) form.append("transcript", JSON.stringify(transcript.data));
    if (voiceNotes.length) form.append("voiceNotes", JSON.stringify(voiceNotes));
    photos.forEach((p) => form.append("photos", p.file, p.name));

    const created = await callApi<{ id: string }>("/api/reports", { method: "POST", body: form });
    if (created.kind !== "ok") {
      setPhase("idle");
      return setError(created.kind === "error" ? created.message : "The server is not reachable.");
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
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-8">
      <h1 className="text-xl font-bold text-slate-900">New site visit</h1>
      <p className="mt-1 text-sm text-slate-500">Add what you collected on site. The copilot fills in the checklist, then you review and sign it.</p>

      <ol className="mt-6 grid grid-cols-4 gap-2">
        {STEPS.map(({ label, Icon }, i) => (
          <li key={label}>
            <button
              type="button"
              disabled={busy}
              onClick={() => setStep(i)}
              className={cn(
                "flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-semibold",
                i === step ? "border-sky-500 bg-sky-50 text-sky-800" : i < step ? "border-emerald-200 bg-white text-emerald-700" : "border-slate-200 bg-white text-slate-500",
              )}
            >
              <span className={cn("flex h-5 w-5 items-center justify-center rounded-full text-[10px]", i < step ? "bg-emerald-500 text-white" : i === step ? "bg-sky-600 text-white" : "bg-slate-100")}>
                {i < step ? <Check className="h-3 w-3" /> : i + 1}
              </span>
              <Icon className="hidden h-3.5 w-3.5 sm:block" />
              <span className="truncate">{label}</span>
            </button>
          </li>
        ))}
      </ol>

      <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        {step === 0 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Import a transcript</h2>
              <p className="text-xs text-slate-500">A JSON file with the recorded conversation (segments with speaker, text and time).</p>
              {transcript ? (
                <FileRow icon={<FileJson className="h-4 w-4" />} label={`${transcript.name} · ${transcript.data.segments.length} segments`} onClear={() => setTranscript(null)} />
              ) : (
                <DropZone accept=".json,application/json" text="Drop transcript.json or click to choose" onFiles={(f) => f[0] && readTranscript(f[0])} />
              )}
            </div>
            <div className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <span className="h-px flex-1 bg-slate-200" /> and / or <span className="h-px flex-1 bg-slate-200" />
            </div>
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Mic className="h-4 w-4" /> Record with the voice copilot
              </h2>
              <p className="mb-2 text-xs text-slate-500">Speak notes about the visit; each recording is added as a voice note.</p>
              <VoiceCopilotWidget onVoiceNote={(n) => setVoiceNotes((prev) => [...prev, { timestamp: n.timestamp, quote: n.quote }])} />
              {voiceNotes.length > 0 && (
                <ul className="mt-3 space-y-1">
                  {voiceNotes.map((n, i) => (
                    <li key={i} className="flex items-start gap-2 rounded-md bg-violet-50 px-2.5 py-1.5 text-xs text-violet-900">
                      <span className="flex-1">“{n.quote}”</span>
                      <button type="button" aria-label="Remove note" onClick={() => setVoiceNotes((prev) => prev.filter((_, j) => j !== i))} className="text-violet-400 hover:text-violet-700">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {step === 1 && (
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Add photos from the visit</h2>
            <p className="text-xs text-slate-500">JPG, PNG, WEBP or HEIC, up to 15 MB each and 80 in total. macOS “._” files are ignored.</p>
            <DropZone accept="image/*,.heic,.heif" multiple text="Drop photos or click to choose" onFiles={addPhotos} />
            {photos.length > 0 && (
              <>
                <p className="mt-3 text-xs font-medium text-slate-600">{photos.length} photo(s)</p>
                <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {photos.map((p) => (
                    <div key={p.url} className="group relative aspect-square overflow-hidden rounded-lg bg-slate-100">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.url} alt={p.name} className="h-full w-full object-cover" />
                      <button
                        type="button"
                        aria-label={`Remove ${p.name}`}
                        onClick={() => removePhoto(p.url)}
                        className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white opacity-0 group-hover:opacity-100"
                      >
                        <X className="h-3 w-3" />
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
            <h2 className="text-sm font-semibold text-slate-900">Which checklist should be filled?</h2>
            <p className="text-xs text-slate-500">Use the standard checklist, one imported before, or import a new one (it’s saved for next time).</p>
            {!checklists ? (
              <p className="mt-4 flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading checklists…
              </p>
            ) : (
              <ul className="mt-3 space-y-1.5">
                {checklists.map((c) => (
                  <li key={c.id}>
                    <label
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5",
                        checklistId === c.id ? "border-sky-500 bg-sky-50" : "border-slate-200 hover:border-slate-300",
                      )}
                    >
                      <input type="radio" name="checklist" checked={checklistId === c.id} onChange={() => setChecklistId(c.id)} className="accent-sky-600" />
                      <span className="flex-1">
                        <span className="block text-sm font-medium text-slate-900">{c.name}</span>
                        <span className="text-[11px] text-slate-500">
                          {c.builtIn ? "Standard" : `Imported ${formatDate(c.createdAt ?? 0)}`} · {c.blocks} blocks
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <DropZone accept=".json,application/json" text="Import a new checklist (.json)" onFiles={(f) => f[0] && importChecklist(f[0])} />
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <label className="block text-xs font-medium text-slate-700">
              Report name
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={200}
                disabled={busy}
                placeholder="e.g. Becker, Hauptstraße 12"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-500"
              />
            </label>
            <ul className="space-y-1 text-xs text-slate-600">
              <Summary ok={!!transcript} text={transcript ? `Transcript: ${transcript.name}` : "No transcript"} />
              <Summary ok={voiceNotes.length > 0} text={`${voiceNotes.length} voice note(s)`} />
              <Summary ok={photos.length > 0} text={`${photos.length} photo(s)`} />
              <Summary ok text={`Checklist: ${checklists?.find((c) => c.id === checklistId)?.name ?? "…"}`} />
            </ul>
            {busy ? (
              <div className="rounded-xl bg-slate-50 p-4">
                <p className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {phase === "uploading" ? "Uploading…" : phase === "generating" ? "The copilot is filling in the checklist. This can take a minute or two." : "Opening the report…"}
                </p>
                <PipelineProgress running={phase === "generating"} finished={phase === "done"} failed={phase === "failed"} />
              </div>
            ) : (
              <button
                type="button"
                onClick={generate}
                disabled={!hasInput}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-sky-600 to-emerald-600 py-3 text-sm font-semibold text-white shadow hover:brightness-110 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" /> Generate checklist
              </button>
            )}
          </div>
        )}

        {error && (
          <p className="mt-4 flex items-center gap-1.5 text-xs text-rose-600">
            <AlertCircle className="h-4 w-4" /> {error}
          </p>
        )}
      </section>

      <div className="mt-4 flex justify-between">
        <button
          type="button"
          onClick={() => setStep((s) => Math.max(0, s - 1))}
          disabled={step === 0 || busy}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" /> Back
        </button>
        {step < STEPS.length - 1 && (
          <button
            type="button"
            onClick={() => setStep((s) => s + 1)}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Next <ChevronRight className="h-4 w-4" />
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
      className={cn("mt-3 cursor-pointer rounded-xl border-2 border-dashed px-4 py-6 text-center", over ? "border-sky-500 bg-sky-50" : "border-slate-300 hover:border-sky-400")}
    >
      <Upload className="mx-auto mb-1 h-5 w-5 text-slate-400" />
      <p className="text-xs font-medium text-slate-700">{text}</p>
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

function FileRow({ icon, label, onClear }: { icon: React.ReactNode; label: string; onClear: () => void }) {
  return (
    <div className="mt-3 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-900 ring-1 ring-emerald-200">
      {icon}
      <span className="flex-1 truncate">{label}</span>
      <button type="button" aria-label="Remove" onClick={onClear} className="text-emerald-500 hover:text-emerald-800">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

function Summary({ ok, text }: { ok: boolean; text: string }) {
  return (
    <li className={cn("flex items-center gap-2", !ok && "text-slate-400")}>
      {ok ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <X className="h-3.5 w-3.5" />} {text}
    </li>
  );
}
