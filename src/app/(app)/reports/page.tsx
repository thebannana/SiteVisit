import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, CircleDashed, FileDown, Lock, PenLine, PlusCircle } from "lucide-react";
import { currentUser } from "@/lib/server/session";
import { listReports } from "@/lib/server/reports";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/format";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const tab = (await searchParams).tab === "closed" ? "closed" : "drafts";
  const all = listReports(user);
  const drafts = all.filter((r) => r.status === "draft");
  const closed = all.filter((r) => r.status === "closed");
  const shown = tab === "closed" ? closed : drafts;
  const isAdmin = user.role === "admin";

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{isAdmin ? "All reports" : "My reports"}</h1>
          <p className="text-sm text-slate-500">Drafts stay editable until every signature is done. Closed reports are read-only and can be saved as PDF.</p>
        </div>
        <Link href="/reports/new" className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white hover:bg-slate-800">
          <PlusCircle className="h-4 w-4" /> New site visit
        </Link>
      </div>

      <div className="mt-6 flex gap-1 rounded-lg bg-slate-200/60 p-1 text-sm font-semibold sm:w-fit">
        <TabLink href="/reports" active={tab === "drafts"} label={`Drafts (${drafts.length})`} />
        <TabLink href="/reports?tab=closed" active={tab === "closed"} label={`Closed (${closed.length})`} />
      </div>

      {shown.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          {tab === "drafts" ? "No drafts. Start a new site visit to create one." : "No closed reports yet."}
        </div>
      ) : (
        <ul className="mt-4 space-y-2">
          {shown.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
              <Link href={`/reports/${r.id}`} className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-900 hover:text-sky-700">{r.title}</p>
                <p className="text-xs text-slate-500">
                  {isAdmin && `${r.ownerName} · `}
                  {r.status === "closed" ? `Closed ${formatDateTime(r.closedAt ?? 0)}` : `Last edited ${formatDateTime(r.updatedAt)}`}
                </p>
              </Link>
              {r.hasResult ? (
                <div className="flex items-center gap-3 text-xs">
                  {r.counts.conflict > 0 && (
                    <span className="inline-flex items-center gap-1 text-amber-700">
                      <AlertTriangle className="h-3.5 w-3.5" /> {r.counts.conflict} conflict{r.counts.conflict === 1 ? "" : "s"}
                    </span>
                  )}
                  {r.counts.missing > 0 && (
                    <span className="inline-flex items-center gap-1 text-rose-700">
                      <CircleDashed className="h-3.5 w-3.5" /> {r.counts.missing} missing
                    </span>
                  )}
                  <span className="text-slate-500">
                    {r.signaturesDone}/{r.signaturesRequired} signed
                  </span>
                </div>
              ) : (
                <span className="text-xs text-rose-600">{r.runError ? "Generation failed" : "Not generated yet"}</span>
              )}
              {r.status === "closed" ? (
                <Link
                  href={`/reports/${r.id}/print`}
                  target="_blank"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <FileDown className="h-3.5 w-3.5" /> PDF
                </Link>
              ) : null}
              <Link
                href={`/reports/${r.id}`}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold",
                  r.status === "closed" ? "bg-slate-100 text-slate-700" : "bg-sky-600 text-white hover:bg-sky-700",
                )}
              >
                {r.status === "closed" ? <Lock className="h-3.5 w-3.5" /> : <PenLine className="h-3.5 w-3.5" />}
                {r.status === "closed" ? "View" : "Continue"}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function TabLink({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link href={href} className={cn("rounded-md px-4 py-1.5 text-center", active ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>
      {label}
    </Link>
  );
}
