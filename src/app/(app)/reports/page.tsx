import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, CircleDashed, FileDown, FileText, Lock, PenLine, PlusCircle } from "lucide-react";
import { currentUser } from "@/lib/server/session";
import { listReports } from "@/lib/server/reports";
import { cn } from "@/lib/utils";
import { getI18n } from "@/i18n/server";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { t, formatDateTime } = await getI18n();
  const tab = (await searchParams).tab === "closed" ? "closed" : "drafts";
  const all = listReports(user);
  const drafts = all.filter((r) => r.status === "draft");
  const closed = all.filter((r) => r.status === "closed");
  const shown = tab === "closed" ? closed : drafts;
  const isAdmin = user.role === "admin";

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{isAdmin ? t("reports.allTitle") : t("reports.myTitle")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-fg-2">{t("reports.intro")}</p>
        </div>
        <Link href="/reports/new" className="btn-primary h-11 sm:h-10">
          <PlusCircle className="h-4 w-4" strokeWidth={1.8} /> {t("reports.new")}
        </Link>
      </div>

      <div className="mt-6 grid grid-cols-2 rounded-xl bg-segment p-0.5 text-sm font-medium sm:inline-grid sm:w-auto">
        <TabLink href="/reports" active={tab === "drafts"} label={t("reports.tab.drafts")} count={drafts.length} />
        <TabLink href="/reports?tab=closed" active={tab === "closed"} label={t("reports.tab.closed")} count={closed.length} />
      </div>

      {shown.length === 0 ? (
        <div className="mt-6 flex flex-col items-center rounded-2xl border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <span className="icon-tile">
            <FileText className="h-5 w-5" strokeWidth={1.6} />
          </span>
          <p className="mt-3 text-sm text-fg-2">{tab === "drafts" ? t("reports.empty.drafts") : t("reports.empty.closed")}</p>
        </div>
      ) : (
        <ul className="mt-4 space-y-2">
          {shown.map((r) => (
            <li key={r.id} className="card flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5 transition hover:border-line-strong">
              <Link href={`/reports/${r.id}`} className="flex min-w-0 flex-1 basis-60 items-center gap-3">
                <span className="icon-tile">
                  {r.status === "closed" ? <Lock className="h-[18px] w-[18px]" strokeWidth={1.6} /> : <PenLine className="h-[18px] w-[18px]" strokeWidth={1.6} />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{r.title}</span>
                  <span className="block truncate text-xs text-fg-2">
                    {isAdmin && `${r.ownerName} · `}
                    {r.status === "closed" ? t("reports.closedAt", { date: formatDateTime(r.closedAt ?? 0) }) : t("reports.editedAt", { date: formatDateTime(r.updatedAt) })}
                  </span>
                </span>
              </Link>
              {r.hasResult ? (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {r.counts.conflict > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-warn-bg px-2 py-0.5 font-medium text-warn">
                      <AlertTriangle className="h-3 w-3" strokeWidth={2} />
                      {r.counts.conflict === 1 ? t("reports.conflict.one", { n: r.counts.conflict }) : t("reports.conflict.other", { n: r.counts.conflict })}
                    </span>
                  )}
                  {r.counts.missing > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-bad-bg px-2 py-0.5 font-medium text-bad">
                      <CircleDashed className="h-3 w-3" strokeWidth={2} /> {t("reports.missing", { n: r.counts.missing })}
                    </span>
                  )}
                  <span className="rounded-full bg-tag-bg px-2 py-0.5 font-medium tabular-nums text-tag">
                    {t("reports.signed", { done: r.signaturesDone, total: r.signaturesRequired })}
                  </span>
                </div>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-bad-bg px-2 py-0.5 text-xs font-medium text-bad">
                  <CircleDashed className="h-3 w-3" strokeWidth={2} /> {r.runError ? t("reports.genFailed") : t("reports.notGenerated")}
                </span>
              )}
              <div className="ml-auto flex items-center gap-2">
                {r.status === "closed" ? (
                  <Link href={`/reports/${r.id}/print`} target="_blank" className="btn-secondary h-9 px-3 text-xs">
                    <FileDown className="h-3.5 w-3.5" strokeWidth={1.8} /> {t("reports.pdf")}
                  </Link>
                ) : null}
                <Link href={`/reports/${r.id}`} className={cn("h-9 px-3 text-xs", r.status === "closed" ? "btn-secondary" : "btn-primary")}>
                  {r.status === "closed" ? <Lock className="h-3.5 w-3.5" strokeWidth={1.8} /> : <PenLine className="h-3.5 w-3.5" strokeWidth={1.8} />}
                  {r.status === "closed" ? t("reports.view") : t("reports.continue")}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function TabLink({ href, active, label, count }: { href: string; active: boolean; label: string; count: number }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] px-4 transition duration-150",
        active ? "bg-surface text-fg shadow-card" : "text-fg-2 hover:text-fg",
      )}
    >
      {label} <span className="tabular-nums text-fg-3">{count}</span>
    </Link>
  );
}
