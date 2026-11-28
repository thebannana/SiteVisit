"use client";

import { AlertTriangle, CheckCircle2, CircleDashed, ShieldCheck } from "lucide-react";
import type { ItemStatus } from "@/types/copilot";
import type { MessageKey } from "@/i18n/dictionary";
import { cn } from "@/lib/utils";
import { useI18n } from "./i18n";

// Status is never conveyed by color alone: every pill has an icon and a label.
const STYLES: Record<ItemStatus, { label: MessageKey; cls: string; Icon: typeof CheckCircle2 }> = {
  filled: { label: "status.filled", cls: "bg-tag-bg text-tag", Icon: CheckCircle2 },
  verified: { label: "status.verified", cls: "bg-ok-bg text-ok", Icon: ShieldCheck },
  conflict: { label: "status.conflict", cls: "bg-warn-bg text-warn", Icon: AlertTriangle },
  missing: { label: "status.missing", cls: "bg-bad-bg text-bad", Icon: CircleDashed },
};

export function StatusBadge({ status, confidence, className }: { status: ItemStatus; confidence?: number; className?: string }) {
  const { t } = useI18n();
  const { label, cls, Icon } = STYLES[status];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap", cls, className)}>
      <Icon className="h-3 w-3" strokeWidth={2} aria-hidden />
      {t(label)}
      {confidence !== undefined && status !== "missing" && <span className="tabular-nums opacity-70">· {Math.round(confidence * 100)}%</span>}
    </span>
  );
}

export function ConfidenceBar({ value }: { value: number }) {
  const { t } = useI18n();
  const pct = Math.round(value * 100);
  return (
    <div className="flex items-center gap-2" title={t("status.confidence", { pct })}>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-track">
        <div className="h-full rounded-full bg-bar" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-[11px] tabular-nums text-fg-2">{pct}%</span>
    </div>
  );
}
