import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/session";
import { listReports } from "@/lib/server/reports";
import { listUsers } from "@/lib/server/users";
import { getAnalyticsKPIs, reportRunPrefix, type AnalyticsKPIs } from "@/lib/integrations/clickhouse";

export const runtime = "nodejs";

/** Admin dashboard data: report numbers from the app database + pipeline telemetry from ClickHouse. */
export async function GET() {
  const admin = await requireUser({ admin: true });
  if (admin instanceof NextResponse) return admin;

  const reports = listReports(admin);
  const users = listUsers();
  const closed = reports.filter((r) => r.status === "closed");
  const generated = reports.filter((r) => r.hasResult);
  const sum = (f: (r: (typeof reports)[number]) => number) => generated.reduce((a, r) => a + f(r), 0);

  const perUser = new Map<string, { name: string; drafts: number; closed: number }>();
  for (const r of reports) {
    const e = perUser.get(r.ownerName) ?? { name: r.ownerName, drafts: 0, closed: 0 };
    if (r.status === "closed") e.closed++;
    else e.drafts++;
    perUser.set(r.ownerName, e);
  }

  let telemetry: AnalyticsKPIs | null = null;
  try {
    // Only count pipeline runs of reports that still exist (runs of deleted reports are left out).
    telemetry = await getAnalyticsKPIs({ runIdPrefixes: reports.map((r) => reportRunPrefix(r.id)) });
  } catch (err) {
    console.warn("[admin/stats] telemetry unavailable:", err);
  }

  return NextResponse.json({
    reports: {
      total: reports.length,
      drafts: reports.length - closed.length,
      closed: closed.length,
      failedGenerations: reports.filter((r) => !r.hasResult && r.runError).length,
      avgHoursToClose: closed.length ? closed.reduce((a, r) => a + ((r.closedAt ?? r.createdAt) - r.createdAt), 0) / closed.length / 3_600_000 : null,
      avgItems: generated.length
        ? {
            filled: sum((r) => r.counts.filled) / generated.length,
            verified: sum((r) => r.counts.verified) / generated.length,
            conflict: sum((r) => r.counts.conflict) / generated.length,
            missing: sum((r) => r.counts.missing) / generated.length,
            total: sum((r) => r.counts.total) / generated.length,
          }
        : null,
    },
    users: { total: users.length, pendingFirstLogin: users.filter((u) => u.pendingFirstLogin).length },
    perUser: [...perUser.values()].sort((a, b) => b.drafts + b.closed - (a.drafts + a.closed)),
    telemetry,
  });
}
