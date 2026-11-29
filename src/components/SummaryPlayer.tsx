"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Square, Volume2 } from "lucide-react";
import { useI18n } from "./i18n";

/** "Listen to summary": a short spoken summary of the report, voiced by Gradium. */
export function SummaryPlayer({ reportId, version }: { reportId: string; version: number }) {
  const { t, locale } = useI18n();
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
  const [caption, setCaption] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);

  const stop = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setState("idle");
  };

  // Stop when leaving the page or when the report changes (the summary would be outdated).
  useEffect(() => stop, [version]);

  const play = async () => {
    setError(null);
    setState("loading");
    try {
      const res = await fetch(`/api/reports/${reportId}/summary-audio?lang=${locale}`);
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? t("summary.error"));
      }
      const text = res.headers.get("X-Summary-Text");
      setCaption(text ? decodeURIComponent(text) : null);
      const url = URL.createObjectURL(await res.blob());
      urlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = stop;
      await audio.play();
      setState("playing");
    } catch (err) {
      stop();
      setError(err instanceof Error ? err.message : t("summary.error"));
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={state === "idle" ? play : stop}
        disabled={state === "loading"}
        aria-pressed={state === "playing"}
        className="btn-secondary h-9 px-3 text-xs"
        title={error ?? undefined}
      >
        {state === "loading" ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : state === "playing" ? (
          <Square className="h-3.5 w-3.5" strokeWidth={1.8} />
        ) : (
          <Volume2 className="h-3.5 w-3.5" strokeWidth={1.8} />
        )}{" "}
        {state === "loading" ? t("summary.loading") : state === "playing" ? t("summary.stop") : t("summary.listen")}
      </button>
      {(state === "playing" && caption) || error ? (
        <p
          role={error ? "alert" : "status"}
          className={`absolute right-0 top-full z-20 mt-2 w-72 rounded-xl border border-line bg-surface p-3 text-xs leading-relaxed shadow-lg sm:w-80 ${error ? "text-bad" : "text-fg-2"}`}
        >
          {error ?? caption}
        </p>
      ) : null}
    </div>
  );
}
