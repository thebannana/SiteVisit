"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2, Mic, Square, Trash2 } from "lucide-react";
import { callApi } from "./api";
import { encodeWav16kMono, formatDuration } from "./audio";
import { useI18n } from "./i18n";

const MAX_MS = 30 * 60 * 1000;
const MIN_MS = 1000;
const BARS = 24;

type Phase = "idle" | "recording" | "preparing" | "transcribing";

/** Records a conversation, has it transcribed on the server and opens the new transcription. */
export function TranscriptionRecorder() {
  const router = useRouter();
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>("idle");
  const [title, setTitle] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  const [error, setError] = useState<string | null>(null);
  // The recorder's onstop handler is created when recording starts; read the name typed since then.
  const titleRef = useRef(title);
  titleRef.current = title;

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const discardRef = useRef(false);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const stopMeters = () => {
    if (tickRef.current) clearInterval(tickRef.current);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    tickRef.current = null;
    rafRef.current = null;
    void audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
  };

  // Release the microphone if the page is left mid-recording.
  useEffect(
    () => () => {
      discardRef.current = true;
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      stopMeters();
    },
    [],
  );

  const upload = async (recording: Blob, durationMs: number) => {
    try {
      setPhase("preparing");
      const wav = await encodeWav16kMono(recording);
      setPhase("transcribing");
      const form = new FormData();
      form.append("audio", wav, "recording.wav");
      form.append("durationMs", String(Math.round(durationMs)));
      if (titleRef.current.trim()) form.append("title", titleRef.current.trim());
      const r = await callApi<{ id: string }>("/api/transcriptions", { method: "POST", body: form });
      if (r.kind !== "ok") throw new Error(r.kind === "error" ? r.message : t("common.serverUnreachable"));
      router.push(`/transcriptions/${r.data.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t("tr.record.failed"));
      setPhase("idle");
    }
  };

  const start = async () => {
    setError(null);
    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError(t("tr.record.unsupported"));
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      setError(t("tr.record.micDenied"));
      return;
    }
    streamRef.current = stream;
    chunksRef.current = [];
    discardRef.current = false;

    const rec = new MediaRecorder(stream);
    recorderRef.current = rec;
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    rec.onstop = () => {
      const durationMs = Date.now() - startedAtRef.current;
      stopMeters();
      setLevels(Array(BARS).fill(0));
      if (discardRef.current) {
        setPhase("idle");
        return;
      }
      if (durationMs < MIN_MS) {
        setError(t("tr.record.tooShort"));
        setPhase("idle");
        return;
      }
      void upload(new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" }), durationMs);
    };

    // Live level meter (purely visual).
    try {
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let last = 0;
      const draw = (ts: number) => {
        if (ts - last > 90) {
          last = ts;
          analyser.getByteTimeDomainData(data);
          let peak = 0;
          for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128);
          setLevels((prev) => [...prev.slice(1), Math.min(1, peak * 2.2)]);
        }
        rafRef.current = requestAnimationFrame(draw);
      };
      rafRef.current = requestAnimationFrame(draw);
    } catch {
      /* the meter is optional */
    }

    rec.start(1000);
    startedAtRef.current = Date.now();
    setElapsed(0);
    setPhase("recording");
    tickRef.current = setInterval(() => {
      const ms = Date.now() - startedAtRef.current;
      setElapsed(ms);
      if (ms >= MAX_MS && recorderRef.current?.state === "recording") recorderRef.current.stop();
    }, 250);
  };

  const stop = () => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  };

  const discard = () => {
    discardRef.current = true;
    stop();
  };

  const busy = phase === "preparing" || phase === "transcribing";

  return (
    <section className="card p-5 sm:p-6">
      <h2 className="text-base font-semibold tracking-tight">{t("tr.record.title")}</h2>

      <label className="mt-4 block text-sm font-medium">
        {t("tr.record.name")}
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          disabled={busy}
          placeholder={t("tr.record.namePlaceholder")}
          className="field mt-1.5 h-11 sm:h-10"
        />
        <span className="mt-1 block text-xs font-normal text-fg-3">{t("tr.record.nameHint")}</span>
      </label>

      <div className="mt-5 rounded-2xl bg-subtle p-4 sm:p-5">
        {phase === "recording" ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-sm font-medium">
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-bad" aria-hidden /> {t("tr.record.recording")}
              </span>
              <span className="font-mono text-lg tabular-nums" aria-live="off">
                {formatDuration(elapsed)}
              </span>
            </div>
            <div className="mt-4 flex h-12 items-center gap-1" aria-hidden>
              {levels.map((l, i) => (
                <span key={i} className="flex-1 rounded-full bg-fg transition-[height] duration-100" style={{ height: `${Math.max(8, l * 100)}%`, opacity: 0.25 + l * 0.75 }} />
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={stop} className="btn-primary h-11 flex-1 sm:h-10 sm:flex-none">
                <Square className="h-3.5 w-3.5 fill-current" strokeWidth={1.8} /> {t("tr.record.stop")}
              </button>
              <button type="button" onClick={discard} className="btn-secondary h-11 sm:h-10">
                <Trash2 className="h-4 w-4" strokeWidth={1.8} /> {t("tr.record.discard")}
              </button>
            </div>
          </>
        ) : busy ? (
          <p className="flex items-center gap-2 py-3 text-sm font-medium" role="status" aria-live="polite">
            <Loader2 className="h-4 w-4 animate-spin" /> {phase === "preparing" ? t("tr.record.preparing") : t("tr.record.transcribing")}
          </p>
        ) : (
          <div className="flex flex-col items-center py-2 text-center">
            <button
              type="button"
              onClick={start}
              aria-label={t("tr.record.start")}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-btn text-btn-fg shadow-card transition hover:bg-btn-hover active:scale-95"
            >
              <Mic className="h-7 w-7" strokeWidth={1.6} />
            </button>
            <p className="mt-3 text-sm font-medium">{t("tr.record.start")}</p>
            <p className="text-xs text-fg-3">{t("tr.record.limit")}</p>
          </div>
        )}
      </div>

      <div aria-live="polite">
        {error && (
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-bad-bg px-3.5 py-2.5 text-sm text-bad">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.8} /> {error}
          </p>
        )}
      </div>
    </section>
  );
}
