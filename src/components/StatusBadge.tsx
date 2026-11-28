import { AlertTriangle, CheckCircle2, CircleDashed, ShieldCheck } from "lucide-react";
import type { ItemStatus } from "@/types/copilot";
import { cn } from "@/lib/utils";

const STYLES: Record<ItemStatus, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  filled: { label: "Filled", cls: "bg-sky-50 text-sky-700 ring-sky-200", Icon: CheckCircle2 },
  verified: { label: "Verified", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200", Icon: ShieldCheck },
  conflict: { label: "Conflict", cls: "bg-amber-50 text-amber-800 ring-amber-300", Icon: AlertTriangle },
  missing: { label: "Missing", cls: "bg-rose-50 text-rose-700 ring-rose-200", Icon: CircleDashed },
};

export function StatusBadge({ status, confidence, className }: { status: ItemStatus; confidence?: number; className?: string }) {
  const { label, cls, Icon } = STYLES[status];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset", cls, className)}>
      <Icon className="h-3 w-3" aria-hidden />
      {label}
      {confidence !== undefined && status !== "missing" && (
        <span className="font-medium opacity-75">· {Math.round(confidence * 100)}%</span>
      )}
    </span>
  );
}

export function ConfidenceBar({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  const color = pct >= 85 ? "bg-emerald-500" : pct >= 65 ? "bg-sky-500" : pct >= 40 ? "bg-amber-500" : "bg-rose-500";
  return (
    <div className="flex items-center gap-2" title={`Confidence ${pct}%`}>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-200">
        <div className={cn("h-full rounded-full", color)} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-[11px] tabular-nums text-slate-500">{pct}%</span>
    </div>
  );
}
