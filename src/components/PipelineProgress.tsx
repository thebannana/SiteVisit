"use client";

import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export const PIPELINE_STAGES = [
  { label: "Vision Triage", detail: "Classify photos from pixels, map them to photo slots" },
  { label: "Transcript Extractor", detail: "Work out who is speaking, extract facts" },
  { label: "Cross-Check & Schema Mapper", detail: "Resolve conflicts, fill the checklist" },
  { label: "Regulations + Telemetry", detail: "Tavily rule lookup, ClickHouse logging" },
] as const;

/**
 * Progress while the pipeline runs. The server answers once at the end, so the first stages
 * advance on a timer and the last one stays active until `finished`.
 */
export function PipelineProgress({ running, finished, failed }: { running: boolean; finished: boolean; failed?: boolean }) {
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (!running) return;
    setActive(0);
    const t = setInterval(() => setActive((a) => Math.min(a + 1, PIPELINE_STAGES.length - 1)), 6000);
    return () => clearInterval(t);
  }, [running]);

  return (
    <ol className="space-y-2.5">
      {PIPELINE_STAGES.map((stage, i) => {
        const state = finished && !failed ? "done" : failed && i === active ? "error" : i < active ? "done" : i === active && running ? "active" : "pending";
        return (
          <li key={stage.label} className="flex items-start gap-2.5">
            <span
              className={cn(
                "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                state === "done" && "bg-emerald-500 text-white",
                state === "active" && "bg-sky-500 text-white",
                state === "error" && "bg-rose-500 text-white",
                state === "pending" && "bg-slate-100 text-slate-400",
              )}
            >
              {state === "done" ? <Check className="h-3 w-3" /> : state === "active" ? <Loader2 className="h-3 w-3 animate-spin" /> : state === "error" ? "!" : i + 1}
            </span>
            <div>
              <p className={cn("text-xs font-semibold", state === "pending" ? "text-slate-400" : "text-slate-800")}>{stage.label}</p>
              <p className="text-[11px] leading-tight text-slate-400">{stage.detail}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
