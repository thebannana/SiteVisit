"use client";

import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { MessageKey } from "@/i18n/dictionary";
import { useI18n } from "./i18n";

export const PIPELINE_STAGES: { label: MessageKey; detail: MessageKey }[] = [
  { label: "pipeline.s1.label", detail: "pipeline.s1.detail" },
  { label: "pipeline.s2.label", detail: "pipeline.s2.detail" },
  { label: "pipeline.s3.label", detail: "pipeline.s3.detail" },
  { label: "pipeline.s4.label", detail: "pipeline.s4.detail" },
];

/**
 * Progress while the pipeline runs. The server answers once at the end, so the first stages
 * advance on a timer and the last one stays active until `finished`.
 */
export function PipelineProgress({ running, finished, failed }: { running: boolean; finished: boolean; failed?: boolean }) {
  const { t } = useI18n();
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (!running) return;
    setActive(0);
    const timer = setInterval(() => setActive((a) => Math.min(a + 1, PIPELINE_STAGES.length - 1)), 6000);
    return () => clearInterval(timer);
  }, [running]);

  return (
    <ol className="space-y-3">
      {PIPELINE_STAGES.map((stage, i) => {
        const state = finished && !failed ? "done" : failed && i === active ? "error" : i < active ? "done" : i === active && running ? "active" : "pending";
        return (
          <li key={stage.label} className="flex items-start gap-3">
            <span
              className={cn(
                "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold",
                state === "done" && "bg-btn text-btn-fg",
                state === "active" && "border border-fg bg-surface text-fg",
                state === "error" && "bg-bad-bg text-bad",
                state === "pending" && "border border-line-strong text-fg-3",
              )}
            >
              {state === "done" ? <Check className="h-3.5 w-3.5" strokeWidth={2.5} /> : state === "active" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : state === "error" ? "!" : i + 1}
            </span>
            <div className="min-w-0">
              <p className={cn("text-sm font-medium", state === "pending" ? "text-fg-3" : "text-fg")}>{t(stage.label)}</p>
              <p className="text-xs leading-snug text-fg-3">{t(stage.detail)}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
