"use client";

import { useEffect } from "react";
import { Printer } from "lucide-react";
import { useI18n } from "./i18n";

/** Opens the browser's print dialog (choose "Save as PDF" there). */
export function PrintButton({ auto }: { auto?: boolean }) {
  const { t } = useI18n();
  useEffect(() => {
    if (!auto) return;
    const timer = setTimeout(() => window.print(), 600); // let photos load first
    return () => clearTimeout(timer);
  }, [auto]);
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#09090b] px-3.5 text-xs font-medium text-white transition hover:bg-[#27272a] active:scale-[0.98] print:hidden"
    >
      <Printer className="h-3.5 w-3.5" strokeWidth={1.8} /> {t("print.button")}
    </button>
  );
}
