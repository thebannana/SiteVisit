import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, BarChart3, FolderOpen, PlusCircle, Users } from "lucide-react";
import { currentUser } from "@/lib/server/session";
import { listReports } from "@/lib/server/reports";
import { getI18n } from "@/i18n/server";

export default async function HomePage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { t } = await getI18n();
  const reports = listReports(user);
  const drafts = reports.filter((r) => r.status === "draft").length;
  const closed = reports.length - drafts;

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">{t("home.hello", { name: user.firstName })}</h1>
      <p className="mt-1 text-sm text-fg-2">{t("home.prompt")}</p>

      {/* Hero: New site visit */}
      <Link
        href="/reports/new"
        className="group relative mt-6 block overflow-hidden rounded-3xl bg-[#09090b] p-6 text-white transition active:scale-[0.995] sm:mt-8 sm:p-10 dark:border dark:border-line dark:bg-surface"
      >
        <div
          aria-hidden
          className="absolute inset-0 opacity-[0.18] [background-image:linear-gradient(#ffffff_1px,transparent_1px),linear-gradient(90deg,#ffffff_1px,transparent_1px)] [background-size:32px_32px] [mask-image:radial-gradient(ellipse_at_top_right,black_10%,transparent_65%)]"
        />
        <div className="relative max-w-xl">
          <p className="text-[11px] font-semibold tracking-wider text-white/50 uppercase">{t("home.hero.eyebrow")}</p>
          <p className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">{t("home.hero.title")}</p>
          <p className="mt-2 text-sm text-white/70">{t("home.hero.text")}</p>
          <span className="mt-6 inline-flex h-10 items-center gap-2 rounded-full bg-white px-5 text-sm font-medium text-[#09090b] transition group-hover:bg-white/90">
            <PlusCircle className="h-4 w-4" strokeWidth={1.8} /> {t("home.hero.cta")}
          </span>
        </div>
      </Link>

      {/* My reports */}
      <Link href="/reports" className="card group mt-4 flex items-center gap-4 p-5 transition hover:border-line-strong sm:p-6">
        <span className="icon-tile">
          <FolderOpen className="h-5 w-5" strokeWidth={1.6} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold tracking-tight">{t("home.reports.title")}</p>
          <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm text-fg-2">
            <span>
              <span className="text-lg font-semibold tabular-nums text-fg">{drafts}</span> {drafts === 1 ? t("home.drafts.one") : t("home.drafts.other")}
            </span>
            <span>
              <span className="text-lg font-semibold tabular-nums text-fg">{closed}</span> {closed === 1 ? t("home.closed.one") : t("home.closed.other")}
            </span>
          </div>
        </div>
        <ArrowRight className="h-5 w-5 shrink-0 text-fg-3 transition group-hover:translate-x-0.5 group-hover:text-fg" strokeWidth={1.6} />
      </Link>

      {user.role === "admin" && (
        <>
          <h2 className="eyebrow mt-10">{t("home.admin")}</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <SmallCard href="/admin/users" Icon={Users} title={t("nav.users")} text={t("home.users.text")} />
            <SmallCard href="/admin/analytics" Icon={BarChart3} title={t("nav.analytics")} text={t("home.analytics.text")} />
          </div>
        </>
      )}
    </main>
  );
}

function SmallCard({ href, Icon, title, text }: { href: string; Icon: typeof PlusCircle; title: string; text: string }) {
  return (
    <Link href={href} className="card group flex items-center gap-4 p-4 transition hover:border-line-strong">
      <span className="icon-tile">
        <Icon className="h-5 w-5" strokeWidth={1.6} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-fg-2">{text}</p>
      </div>
      <ArrowRight className="h-4 w-4 shrink-0 text-fg-3 transition group-hover:translate-x-0.5 group-hover:text-fg" strokeWidth={1.6} />
    </Link>
  );
}
