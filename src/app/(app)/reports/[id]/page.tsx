import { notFound, redirect } from "next/navigation";
import { ReportReview } from "@/components/ReportReview";
import { currentUser } from "@/lib/server/session";
import { accessibleReport, isGenerating, toDetail } from "@/lib/server/reports";

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const row = accessibleReport(user, (await params).id);
  if (!row) notFound();
  return <ReportReview initial={toDetail(row)} generatingNow={isGenerating(String(row.id))} />;
}
