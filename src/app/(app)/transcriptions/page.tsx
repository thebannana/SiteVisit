import Link from "next/link";
import { redirect } from "next/navigation";
import { AudioLines, ChevronRight, Clock, MessagesSquare, Users } from "lucide-react";
import { TranscriptionRecorder } from "@/components/TranscriptionRecorder";
import { formatDuration } from "@/components/audio";
import { currentUser } from "@/lib/server/session";
import { listTranscriptions } from "@/lib/server/transcriptions";
import { getI18n } from "@/i18n/server";

export default async function TranscriptionsPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { t, formatDateTime } = await getI18n();
  const items = listTranscriptions(user);

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-2xl font-semibold tracking-tight">{t("tr.title")}</h1>
      <p className="mt-1 max-w-2xl text-sm text-fg-2">{t("tr.intro")}</p>

      <div className="mt-6">
        <TranscriptionRecorder />
      </div>

      <h2 className="eyebrow mt-8 mb-2">{t("tr.list.title")}</h2>
      {items.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-line-strong bg-surface px-6 py-10 text-center">
          <span className="icon-tile">
            <AudioLines className="h-5 w-5" strokeWidth={1.6} />
          </span>
          <p className="mt-3 text-sm text-fg-2">{t("tr.list.empty")}</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((it) => (
            <li key={it.id}>
              <Link href={`/transcriptions/${it.id}`} className="card group flex items-center gap-3 px-4 py-3.5 transition hover:border-line-strong">
                <span className="icon-tile">
                  <AudioLines className="h-[18px] w-[18px]" strokeWidth={1.6} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{it.title}</span>
                  {it.summary && <span className="mt-0.5 line-clamp-2 block text-xs text-fg-2">{it.summary}</span>}
                  <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-fg-3">
                    <span>{formatDateTime(it.createdAt)}</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" strokeWidth={1.8} /> {formatDuration(it.durationMs)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessagesSquare className="h-3 w-3" strokeWidth={1.8} /> {t("tr.list.segments", { n: it.segmentCount })}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3 w-3" strokeWidth={1.8} />{" "}
                      {it.speakerCount === 1 ? t("tr.list.speakers.one", { n: it.speakerCount }) : t("tr.list.speakers.other", { n: it.speakerCount })}
                    </span>
                    {it.language && <span className="rounded-full bg-tag-bg px-1.5 py-0.5 font-medium text-tag uppercase">{it.language}</span>}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-fg-3 transition group-hover:translate-x-0.5 group-hover:text-fg" strokeWidth={1.8} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
