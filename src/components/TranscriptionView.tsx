"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ChevronLeft, Clock, Download, FileText, Sparkles, Trash2, Users } from "lucide-react";
import type { TranscriptSegment, TranscriptionDetail } from "@/lib/reportTypes";
import { cn } from "@/lib/utils";
import { callApi } from "./api";
import { formatDuration } from "./audio";
import { formatTime } from "./checklistLogic";
import { useI18n } from "./i18n";

// Monochrome speaker styles: the first speaker is solid, the others are shades of gray.
const SPEAKER_STYLES = ["bg-btn text-btn-fg", "bg-subtle-2 text-fg", "bg-tag-bg text-tag ring-1 ring-line-strong", "bg-surface text-fg ring-1 ring-line-strong"];

function initials(speaker: string) {
  const n = speaker.match(/\d+/)?.[0];
  return n ? `S${n}` : speaker.slice(0, 2).toUpperCase();
}

/** Reading view of one recorded transcription: consecutive segments of a speaker are grouped like a chat. */
export function TranscriptionView({ transcription }: { transcription: TranscriptionDetail }) {
  const router = useRouter();
  const { t, formatDateTime } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { transcript } = transcription;

  const speakerIndex = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of transcript.segments) if (!m.has(s.speaker)) m.set(s.speaker, m.size);
    return m;
  }, [transcript.segments]);

  const groups = useMemo(() => {
    const out: { speaker: string; segments: TranscriptSegment[] }[] = [];
    for (const s of transcript.segments) {
      const last = out[out.length - 1];
      if (last && last.speaker === s.speaker) last.segments.push(s);
      else out.push({ speaker: s.speaker, segments: [s] });
    }
    return out;
  }, [transcript.segments]);

  const download = () => {
    const blob = new Blob([JSON.stringify(transcript, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${transcription.title.replace(/[^\p{L}\p{N}\-_ ]/gu, "").trim().replace(/\s+/g, "-") || "transcript"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const remove = async () => {
    if (!window.confirm(t("tr.detail.confirmDelete", { title: transcription.title }))) return;
    setDeleting(true);
    const r = await callApi(`/api/transcriptions/${transcription.id}`, { method: "DELETE" });
    if (r.kind === "ok") {
      router.push("/transcriptions");
      router.refresh();
    } else {
      setDeleting(false);
      setError(r.kind === "error" ? r.message : t("tr.detail.err.delete"));
    }
  };

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
      <Link href="/transcriptions" className="btn-ghost -ml-2 h-9 px-2 text-xs">
        <ChevronLeft className="h-4 w-4" strokeWidth={1.8} /> {t("tr.detail.back")}
      </Link>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight break-words">{transcription.title}</h1>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-2">
            <span>{formatDateTime(transcription.createdAt)}</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" strokeWidth={1.8} /> {formatDuration(transcription.durationMs)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Users className="h-3.5 w-3.5" strokeWidth={1.8} />
              {transcription.speakerCount === 1
                ? t("tr.list.speakers.one", { n: transcription.speakerCount })
                : t("tr.list.speakers.other", { n: transcription.speakerCount })}
            </span>
            {transcription.language && <span>{t("tr.detail.language", { lang: transcription.language.toUpperCase() })}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/reports/new?transcription=${transcription.id}`} className="btn-primary h-10 px-3.5 text-xs">
            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.8} /> {t("tr.detail.use")}
          </Link>
          <button type="button" onClick={download} className="btn-secondary h-10 px-3 text-xs">
            <Download className="h-3.5 w-3.5" strokeWidth={1.8} /> {t("tr.detail.download")}
          </button>
          <button type="button" onClick={remove} disabled={deleting} className="btn-secondary h-10 px-3 text-xs">
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} /> {t("tr.detail.delete")}
          </button>
        </div>
      </div>

      <div aria-live="polite">
        {error && (
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-bad-bg px-3.5 py-2.5 text-sm text-bad">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.8} /> {error}
          </p>
        )}
      </div>

      {transcription.summary && (
        <section className="card mt-6 p-5">
          <h2 className="eyebrow mb-1.5">{t("tr.detail.summary")}</h2>
          <p className="text-sm leading-relaxed break-words">{transcription.summary}</p>
        </section>
      )}

      <h2 className="eyebrow mt-8 mb-3">{t("tr.detail.conversation")}</h2>
      {groups.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-line-strong bg-surface px-6 py-10 text-center">
          <span className="icon-tile">
            <FileText className="h-5 w-5" strokeWidth={1.6} />
          </span>
          <p className="mt-3 text-sm text-fg-2">{t("tr.detail.empty")}</p>
        </div>
      ) : (
        <ol className="space-y-5">
          {groups.map((g, gi) => {
            const style = SPEAKER_STYLES[(speakerIndex.get(g.speaker) ?? 0) % SPEAKER_STYLES.length];
            return (
              <li key={gi} className="flex gap-3">
                <span className={cn("mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold", style)} aria-hidden>
                  {initials(g.speaker)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-baseline gap-2 text-xs">
                    <span className="font-semibold">{g.speaker}</span>
                    <span className="font-mono tabular-nums text-fg-3">{formatTime(g.segments[0].timeSeconds)}</span>
                  </p>
                  <div className="mt-1 space-y-1.5">
                    {g.segments.map((s, si) => (
                      <p key={si} className="group relative text-[15px] leading-relaxed break-words">
                        {si > 0 && (
                          <span className="absolute top-1 -left-12 hidden w-9 text-right font-mono text-[10px] tabular-nums text-fg-3 sm:group-hover:block">
                            {formatTime(s.timeSeconds)}
                          </span>
                        )}
                        {s.text}
                      </p>
                    ))}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </main>
  );
}
