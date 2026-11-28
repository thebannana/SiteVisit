import { notFound, redirect } from "next/navigation";
import { PrintButton } from "@/components/PrintButton";
import { FILLABLE_TYPES, computeVisibility, describeValue, segmentKey } from "@/components/checklistLogic";
import { currentUser } from "@/lib/server/session";
import { accessibleReport, toDetail } from "@/lib/server/reports";
import { formatDateTime } from "@/lib/format";

const STATUS_LABEL = { filled: "Filled by copilot", verified: "Verified", conflict: "Conflict", missing: "Missing" } as const;

/** Clean, read-only layout of a closed report for printing / saving as PDF. */
export default async function PrintReportPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const row = accessibleReport(user, (await params).id);
  if (!row) notFound();
  const report = toDetail(row);
  if (report.status !== "closed") redirect(`/reports/${report.id}`);

  const { checklist, items, signatures } = report;
  const visibility = computeVisibility(checklist, items);

  return (
    <main className="mx-auto w-full max-w-3xl bg-white px-8 py-8 text-slate-900 print:max-w-none print:px-0 print:py-0">
      <div className="mb-6 flex items-start justify-between gap-4 border-b border-slate-300 pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Site visit report</p>
          <h1 className="text-2xl font-bold">{report.title}</h1>
          <p className="mt-1 text-xs text-slate-600">
            {checklist.name ?? "Checklist"} · prepared by {report.ownerName} · created {formatDateTime(report.createdAt)} · closed{" "}
            {formatDateTime(report.closedAt ?? 0)}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {report.counts.total} fields: {report.counts.verified} verified, {report.counts.filled} filled by copilot, {report.counts.conflict} conflicts, {report.counts.missing} missing
          </p>
        </div>
        <PrintButton auto />
      </div>

      {report.result && report.result.flags.length > 0 && (
        <section className="mb-6 break-inside-avoid">
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide">Planner red flags</h2>
          <ul className="space-y-1.5 text-xs">
            {report.result.flags.map((f) => (
              <li key={f.id}>
                <span className="font-semibold">[{f.level.toUpperCase()}] {f.title}</span> · {f.description}
                {f.regulationCheck && (
                  <span className="text-slate-500">
                    {" "}
                    Source: {f.regulationCheck.sourceTitle} ({f.regulationCheck.sourceUrl})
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
            <h2 className="mb-2 rounded px-2 py-1 text-sm font-bold print:border print:border-slate-400" style={{ backgroundColor: block.backgroundColor, color: block.textColor }}>
              {block.name}
            </h2>
            {block.segments.map((segment, si) =>
              !visibility.segments.has(segmentKey(bi, si)) ? null : (
                <div key={si} className="mb-3 break-inside-avoid">
                  <h3 className="mb-1 border-b border-slate-200 text-xs font-semibold text-slate-700">{segment.name}</h3>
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
                                <td className="py-1">{s ? `Signed by ${s.signerName} on ${formatDateTime(s.signedAt)} (SMS verified, ${s.phoneHint})` : "Not signed"}</td>
                              </tr>
                            );
                          }
                          return (
                            <tr key={item.id} className="align-top">
                              <td className="w-1/2 py-1 pr-3 font-medium">{item.title}</td>
                              <td className="py-1">
                                {item.type === "Image" ? (
                                  <div className="flex flex-wrap gap-1">
                                    {Object.values(r?.imageParts ?? {})
                                      .flat()
                                      .map((url) => (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img key={url} src={url} alt="" className="h-16 w-16 rounded object-cover" />
                                      ))}
                                    {!Object.values(r?.imageParts ?? {}).flat().length && <span className="text-slate-400">No photo</span>}
                                  </div>
                                ) : (
                                  describeValue(item, r)
                                )}
                                <span className="ml-2 text-[10px] text-slate-400">{STATUS_LABEL[r?.status ?? "missing"]}</span>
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
    </main>
  );
}
