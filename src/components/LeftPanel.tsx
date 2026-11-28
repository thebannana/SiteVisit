"use client";

import { useRef, useState } from "react";
import {
  Check,
  FileJson,
  Images,
  Loader2,
  MessageSquareText,
  Mic,
  Sparkles,
  Upload,
  X,
  AlertCircle,
} from "lucide-react";
import type { Checklist } from "@/types/checklist.types";
import { cn } from "@/lib/utils";
import type { PresetVisit, Transcript } from "./mockData";

export type UploadedPhoto = { name: string; url: string; file: File };
export type UploadedJson<T> = { name: string; data: T };

export const PIPELINE_STAGES = [
  { id: "vision", label: "Vision Triage", detail: "Classify photos from pixels, map to ImagePart slots" },
  { id: "transcript", label: "Transcript Extractor", detail: "Infer speaker roles, extract claims" },
  { id: "crosscheck", label: "Cross-Check & Schema Mapper", detail: "Resolve conflicts, fill checklist schema" },
  { id: "grounding", label: "Tavily + ClickHouse", detail: "Regulation lookup & telemetry" },
] as const;

export type StageState = "pending" | "active" | "done" | "error";

type Props = {
  presets: PresetVisit[];
  selectedVisitId: string | null;
  onSelectVisit: (id: string) => void;
  photos: UploadedPhoto[];
  transcript: UploadedJson<Transcript> | null;
  checklist: UploadedJson<Checklist> | null;
  onAddPhotos: (photos: UploadedPhoto[]) => void;
  onRemovePhoto: (url: string) => void;
  onTranscript: (t: UploadedJson<Transcript> | null) => void;
  onChecklist: (c: UploadedJson<Checklist> | null) => void;
  onGenerate: () => void;
  running: boolean;
  stages: StageState[];
  runNote: string | null;
  voiceSlot: React.ReactNode;
};

const isJunk = (f: File) => {
  const path = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
  return path.includes("__MACOSX/") || f.name.startsWith("._");
};

export function LeftPanel(p: Props) {
  const [over, setOver] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const ingest = async (fileList: FileList | File[]) => {
    setDropError(null);
    const files = Array.from(fileList).filter((f) => !isJunk(f));
    const photos: UploadedPhoto[] = [];
    for (const f of files) {
      if (f.type.startsWith("image/") || /\.(jpe?g|png|heic|webp)$/i.test(f.name)) {
        photos.push({ name: f.name, url: URL.createObjectURL(f), file: f });
      } else if (f.name.toLowerCase().endsWith(".json")) {
        try {
          const data = JSON.parse(await f.text());
          if (data && Array.isArray(data.segments)) p.onTranscript({ name: f.name, data });
          else if (data && Array.isArray(data.blocks)) p.onChecklist({ name: f.name, data });
          else setDropError(`${f.name}: not a transcript (segments[]) or checklist (blocks[]).`);
        } catch {
          setDropError(`${f.name}: invalid JSON.`);
        }
      }
    }
    if (photos.length) p.onAddPhotos(photos);
  };

  const done = p.stages.filter((s) => s === "done").length;

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Visit selector */}
      <section>
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Demo visits</h2>
        <div className="space-y-1.5">
          {p.presets.map((v) => {
            const active = v.id === p.selectedVisitId;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => p.onSelectVisit(v.id)}
                className={cn(
                  "w-full rounded-lg border px-3 py-2 text-left transition-colors",
                  active ? "border-sky-500 bg-sky-50 ring-1 ring-sky-200" : "border-slate-200 bg-white hover:border-slate-300",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900">
                    {v.label} · {v.customer}
                  </span>
                  {active && <Check className="h-4 w-4 text-sky-600" />}
                </div>
                <p className="truncate text-xs text-slate-500">{v.subtitle}</p>
                <p className="mt-0.5 text-[10px] text-slate-400">
                  {v.transcript.segments.length} segments · {Math.round(v.transcript.segments.at(-1)!.timeSeconds / 60)} min
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Drop zone */}
      <section>
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Or upload your own</h2>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            ingest(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          className={cn(
            "cursor-pointer rounded-xl border-2 border-dashed px-3 py-4 text-center transition-colors",
            over ? "border-sky-500 bg-sky-50" : "border-slate-300 bg-white hover:border-sky-400",
          )}
        >
          <Upload className="mx-auto mb-1 h-5 w-5 text-slate-400" />
          <p className="text-xs font-medium text-slate-700">Drop photos, transcript.json, checklist.json</p>
          <p className="text-[10px] text-slate-400">__MACOSX/ and ._ files are ignored</p>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept="image/*,.json,application/json"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) ingest(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
        {dropError && (
          <p className="mt-1.5 flex items-center gap-1 text-xs text-rose-600">
            <AlertCircle className="h-3.5 w-3.5" /> {dropError}
          </p>
        )}

        <ul className="mt-2 space-y-1 text-xs">
          <UploadRow
            icon={<Images className="h-3.5 w-3.5" />}
            label={p.photos.length ? `${p.photos.length} photo(s)` : "No photos"}
            muted={!p.photos.length}
            onClear={p.photos.length ? () => p.photos.forEach((ph) => p.onRemovePhoto(ph.url)) : undefined}
          />
          <UploadRow
            icon={<MessageSquareText className="h-3.5 w-3.5" />}
            label={p.transcript ? `${p.transcript.name} · ${p.transcript.data.segments.length} seg.` : "Transcript: from preset"}
            muted={!p.transcript}
            onClear={p.transcript ? () => p.onTranscript(null) : undefined}
          />
          <UploadRow
            icon={<FileJson className="h-3.5 w-3.5" />}
            label={p.checklist ? `${p.checklist.name} · ${p.checklist.data.blocks.length} blocks` : "Checklist: Reonic example"}
            muted={!p.checklist}
            onClear={p.checklist ? () => p.onChecklist(null) : undefined}
          />
        </ul>
        {p.photos.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {p.photos.slice(0, 12).map((ph) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={ph.url} src={ph.url} alt={ph.name} className="h-9 w-9 rounded object-cover" />
            ))}
            {p.photos.length > 12 && <span className="self-center text-[10px] text-slate-400">+{p.photos.length - 12}</span>}
          </div>
        )}
      </section>

      {/* Voice copilot slot (Person 3) */}
      <section>
        <h2 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          <Mic className="h-3 w-3" /> Voice copilot
        </h2>
        {p.voiceSlot}
      </section>

      {/* Generate + stepper */}
      <section className="mt-auto rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <button
          type="button"
          onClick={p.onGenerate}
          disabled={p.running}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-sky-600 to-emerald-600 py-2.5 text-sm font-semibold text-white shadow hover:brightness-110 disabled:opacity-70"
        >
          {p.running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {p.running ? "Generating…" : "Generate Filled Checklist"}
        </button>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-500"
            style={{ width: `${(done / PIPELINE_STAGES.length) * 100}%` }}
          />
        </div>
        <ol className="mt-3 space-y-2">
          {PIPELINE_STAGES.map((stage, i) => {
            const st = p.stages[i];
            return (
              <li key={stage.id} className="flex items-start gap-2.5">
                <span
                  className={cn(
                    "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                    st === "done" && "bg-emerald-500 text-white",
                    st === "active" && "bg-sky-500 text-white",
                    st === "error" && "bg-rose-500 text-white",
                    st === "pending" && "bg-slate-100 text-slate-400",
                  )}
                >
                  {st === "done" ? <Check className="h-3 w-3" /> : st === "active" ? <Loader2 className="h-3 w-3 animate-spin" /> : st === "error" ? "!" : i + 1}
                </span>
                <div className="min-w-0">
                  <p className={cn("text-xs font-semibold", st === "pending" ? "text-slate-400" : "text-slate-800")}>{stage.label}</p>
                  <p className="text-[10px] leading-tight text-slate-400">{stage.detail}</p>
                </div>
              </li>
            );
          })}
        </ol>
        {p.runNote && <p className="mt-2 rounded-md bg-slate-50 px-2 py-1 text-[10px] text-slate-500">{p.runNote}</p>}
      </section>
    </div>
  );
}

function UploadRow({ icon, label, muted, onClear }: { icon: React.ReactNode; label: string; muted?: boolean; onClear?: () => void }) {
  return (
    <li className={cn("flex items-center gap-1.5", muted ? "text-slate-400" : "text-slate-700")}>
      {icon}
      <span className="truncate">{label}</span>
      {onClear && (
        <button type="button" onClick={onClear} className="ml-auto rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Clear">
          <X className="h-3 w-3" />
        </button>
      )}
    </li>
  );
}

/** Placeholder reserved for Person 3's `<VoiceCopilotWidget />` (src/components/VoiceCopilotWidget.tsx). */
export function VoiceWidgetPlaceholder() {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-dashed border-violet-300 bg-violet-50/50 px-3 py-3">
      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-violet-100">
        <Mic className="h-4 w-4 text-violet-600" />
      </div>
      <div>
        <p className="text-xs font-semibold text-violet-900">Gradium voice copilot</p>
        <p className="text-[10px] text-violet-700/80">Reserved slot · VoiceCopilotWidget lands here</p>
      </div>
    </div>
  );
}
