import { notFound, redirect } from "next/navigation";
import { PrintButton } from "@/components/PrintButton";
import { FILLABLE_TYPES, computeVisibility, describeValue, segmentKey } from "@/components/checklistLogic";
import { currentUser } from "@/lib/server/session";
import { accessibleReport, toDetail } from "@/lib/server/reports";
import { getI18n } from "@/i18n/server";

const STATUS_LABEL = { filled: "print.status.filled", verified: "print.status.verified", conflict: "print.status.conflict", missing: "print.status.missing" } as const;

/** Clean, read-only layout of a closed report for printing / saving as PDF. Always a light document, in both themes. */
export default async function PrintReportPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const row = accessibleReport(user, (await params).id);
  if (!row) notFound();
  const report = toDetail(row);
  if (report.status !== "closed") redirect(`/reports/${report.id}`);
  const { t, formatDateTime } = await getI18n();

  const { checklist, items, signatures } = report;
  const visibility = computeVisibility(checklist, items);

  return (
    <div className="flex-1 bg-canvas py-6 sm:py-8 print:bg-white print:py-0">
      <main className="mx-auto w-full max-w-3xl rounded-2xl border border-[#e4e4e7] bg-white px-5 py-8 text-[#09090b] shadow-card [color-scheme:light] sm:px-8 print:max-w-none print:rounded-none print:border-0 print:px-0 print:py-0 print:shadow-none">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-[#e4e4e7] pb-5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-wider text-[#a1a1aa] uppercase">{t("print.eyebrow")}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">{report.title}</h1>
            <p className="mt-1.5 text-xs text-[#52525b]">
              {t("print.meta", {
                checklist: checklist.name ?? t("print.checklistFallback"),
                owner: report.ownerName,
                created: formatDateTime(report.createdAt),
                closed: formatDateTime(report.closedAt ?? 0),
              })}
            </p>
            <p className="mt-1 text-xs text-[#52525b]">
              {t("print.counts", {
                total: report.counts.total,
                verified: report.counts.verified,
                filled: report.counts.filled,
                conflict: report.counts.conflict,
                missing: report.counts.missing,
              })}
            </p>
          </div>
          <PrintButton auto />
        </div>

        {report.result && report.result.flags.length > 0 && (
          <section className="mb-6 break-inside-avoid">
            <h2 className="mb-2 text-sm font-semibold tracking-wide uppercase">{t("print.flags")}</h2>
            <ul className="space-y-1.5 text-xs">
              {report.result.flags.map((f) => (
                <li key={f.id}>
                  <span className="font-semibold">
                    [{f.level.toUpperCase()}] {f.title}
                  </span>{" "}
                  · {f.description}
                  {f.regulationCheck && (
                    <span className="text-[#71717a]">
                      {" "}
                      {t("print.source")} {f.regulationCheck.sourceTitle} ({f.regulationCheck.sourceUrl})
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {checklist.blocks.map((block, bi) =>
          !visibility.blocks.has(bi) ? null : (
            <section key={bi} className="mb-5">
              <h2 className="mb-2 rounded-lg px-2.5 py-1.5 text-sm font-semibold print:border print:border-[#a1a1aa]" style={{ backgroundColor: block.backgroundColor, color: block.textColor }}>
                {block.name}
              </h2>
              {block.segments.map((segment, si) =>
                !visibility.segments.has(segmentKey(bi, si)) ? null : (
                  <div key={si} className="mb-3 break-inside-avoid">
                    <h3 className="mb-1 border-b border-[#e4e4e7] pb-0.5 text-xs font-semibold text-[#3f3f46]">{segment.name}</h3>
                    <table className="w-full text-xs">
                      <tbody>
                        {segment.items
                          .filter((i) => visibility.items.has(i.id) && (FILLABLE_TYPES.has(i.type) || i.type === "Signature"))
                          .map((item) => {
                            const r = items[item.id];
                            if (item.type === "Signature") {
                              const s = signatures[item.id];
                              return (
                                <tr key={item.id} className="align-top">
                                  <td className="w-1/2 py-1 pr-3 font-medium">{item.title}</td>
                                  <td className="py-1">{s ? t("print.signedBy", { name: s.signerRole ? `${s.signerName} (${t(`cl.role.${s.signerRole}`)})` : s.signerName, date: formatDateTime(s.signedAt), hint: s.phoneHint }) : t("print.notSigned")}</td>
                                </tr>
                              );
                            }
                            return (
                              <tr key={item.id} className="align-top">
                                <td className="w-1/2 py-1 pr-3 font-medium">{item.title}</td>
                                <td className="py-1 break-words">
                                  {item.type === "Image" ? (
                                    <div className="flex flex-wrap gap-1">
                                      {Object.values(r?.imageParts ?? {})
                                        .flat()
                                        .map((url) => (
                                          // eslint-disable-next-line @next/next/no-img-element
                                          <img key={url} src={url} alt="" className="h-16 w-16 rounded-md object-cover" />
                                        ))}
                                      {!Object.values(r?.imageParts ?? {}).flat().length && <span className="text-[#a1a1aa]">{t("print.noPhoto")}</span>}
                                    </div>
                                  ) : (
                                    describeValue(item, r)
                                  )}
                                  <span className="ml-2 text-[10px] text-[#a1a1aa]">{t(STATUS_LABEL[r?.status ?? "missing"])}</span>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                ),
              )}
            </section>
          ),
        )}

        {report.events.length > 0 && (
          <section className="mt-6 break-inside-avoid">
            <h2 className="mb-2 text-sm font-bold uppercase tracking-wide">{t("print.history")}</h2>
            <ul className="space-y-1 text-xs">
              {report.events.map((e) => {
                const d = e.details ?? {};
                const line =
                  e.type === "signed"
                    ? t("history.signed", { name: String(d.signerName ?? e.actorName) })
                    : e.type === "closed"
                      ? t("history.closed", { name: e.actorName })
                      : `${t("history.reopened", { name: e.actorName })}${e.reason ? `: “${e.reason}”` : ""}`;
                return (
                  <li key={e.id}>
                    <span className="text-slate-500">{formatDateTime(e.createdAt)}</span> · {line}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
