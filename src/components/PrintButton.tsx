"use client";

import { useEffect } from "react";
import { Printer } from "lucide-react";

/** Opens the browser's print dialog (choose "Save as PDF" there). */
export function PrintButton({ auto }: { auto?: boolean }) {
  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => window.print(), 600); // let photos load first
    return () => clearTimeout(t);
  }, [auto]);
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 print:hidden"
    >
      <Printer className="h-3.5 w-3.5" /> Print / Save as PDF
    </button>
  );
}
