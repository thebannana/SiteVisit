import { notFound, redirect } from "next/navigation";
import { ReportReview } from "@/components/ReportReview";
import { currentUser } from "@/lib/server/session";
import { accessibleReport, isGenerating, toDetail } from "@/lib/server/reports";

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const row = accessibleReport(user, (await params).id);
  if (!row) notFound();
  // Owners and admins may reopen a closed report (shown once it is closed, even after signing on the page).
  const mayReopen = user.role === "admin" || String(row.owner_id) === user.id;
  return <ReportReview initial={toDetail(row)} generatingNow={isGenerating(String(row.id))} canReopen={mayReopen} />;
}
