import Link from "next/link";
import { redirect } from "next/navigation";
import { BarChart3, FolderOpen, PlusCircle, Users } from "lucide-react";
import { currentUser } from "@/lib/server/session";
import { listReports } from "@/lib/server/reports";

export default async function HomePage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const reports = listReports(user);
  const drafts = reports.filter((r) => r.status === "draft").length;
  const closed = reports.length - drafts;

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-10">
      <h1 className="text-2xl font-bold text-slate-900">Hello, {user.firstName}</h1>
      <p className="mt-1 text-sm text-slate-500">What would you like to do?</p>

      <div className="mt-8 grid gap-5 sm:grid-cols-2">
        <BigCard
          href="/reports/new"
          Icon={PlusCircle}
          title="New site visit"
          text="Add a transcript or recording, photos and a checklist. The copilot fills in the checklist for you to review and sign."
          accent="from-sky-600 to-emerald-600"
        />
        <BigCard
          href="/reports"
          Icon={FolderOpen}
          title="My reports"
          text={`${drafts} draft${drafts === 1 ? "" : "s"} to finish · ${closed} closed report${closed === 1 ? "" : "s"}`}
          accent="from-slate-700 to-slate-900"
        />
      </div>

      {user.role === "admin" && (
        <>
          <h2 className="mt-10 text-xs font-semibold uppercase tracking-wider text-slate-500">Admin</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <SmallCard href="/admin/users" Icon={Users} title="Users" text="Create accounts and send temporary passwords." />
            <SmallCard href="/admin/analytics" Icon={BarChart3} title="Analytics" text="Reports, pipeline quality and timing." />
          </div>
        </>
      )}
    </main>
  );
}

function BigCard({ href, Icon, title, text, accent }: { href: string; Icon: typeof PlusCircle; title: string; text: string; accent: string }) {
  return (
    <Link
      href={href}
      className="group flex min-h-52 flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
    >
      <div className={`flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br ${accent} text-white shadow`}>
        <Icon className="h-7 w-7" />
      </div>
      <div>
        <p className="text-xl font-bold text-slate-900 group-hover:text-sky-700">{title}</p>
        <p className="mt-1 text-sm text-slate-500">{text}</p>
      </div>
    </Link>
  );
}

function SmallCard({ href, Icon, title, text }: { href: string; Icon: typeof PlusCircle; title: string; text: string }) {
  return (
    <Link href={href} className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-violet-300">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
        <Icon className="h-5 w-5" />
      </div>
      <div>
        <p className="text-sm font-semibold text-slate-900">{title}</p>
        <p className="text-xs text-slate-500">{text}</p>
      </div>
    </Link>
  );
}
