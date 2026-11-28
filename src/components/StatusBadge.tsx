import { AlertTriangle, CheckCircle2, CircleDashed, ShieldCheck } from "lucide-react";
import type { ItemStatus } from "@/types/copilot";
import { cn } from "@/lib/utils";

const STYLES: Record<
  ItemStatus,
  { label: string; bg: string; fg: string; dot: string; Icon: typeof CheckCircle2 }
> = {
  filled: {
    label: "Filled",
    bg: "var(--status-neutral-bg)",
    fg: "var(--status-neutral-fg)",
    dot: "currentColor",
    Icon: CheckCircle2,
  },
  verified: {
    label: "Verified",
    bg: "var(--status-success-bg)",
    fg: "var(--status-success-fg)",
    dot: "currentColor",
    Icon: ShieldCheck,
  },
  conflict: {
    label: "Conflict",
    bg: "var(--status-warning-bg)",
    fg: "var(--status-warning-fg)",
    dot: "currentColor",
    Icon: AlertTriangle,
  },
  missing: {
    label: "Missing",
    bg: "var(--status-danger-bg)",
    fg: "var(--status-danger-fg)",
    dot: "currentColor",
    Icon: CircleDashed,
  },
};

export function StatusBadge({
  status,
  confidence,
  className,
}: {
  status: ItemStatus;
  confidence?: number;
  className?: string;
}) {
  const { label, bg, fg, Icon } = STYLES[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
        className,
      )}
      style={{ backgroundColor: bg, color: fg }}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden strokeWidth={1.75} />
      {label}
      {confidence !== undefined && status !== "missing" && (
        <span className="tabular-nums opacity-75">· {Math.round(confidence * 100)}%</span>
      )}
    </span>
  );
}

export function ConfidenceBar({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  return (
    <div className="flex items-center gap-2" title={`Confidence ${pct}%`}>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--border-subtle)]">
        <div
          className="h-full rounded-full bg-[var(--accent-bg)]"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">{pct}%</span>
    </div>
  );
}
