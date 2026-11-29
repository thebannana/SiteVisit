import { notFound, redirect } from "next/navigation";
import { TranscriptionView } from "@/components/TranscriptionView";
import { currentUser } from "@/lib/server/session";
import { getTranscription } from "@/lib/server/transcriptions";

export default async function TranscriptionPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const transcription = getTranscription(user, (await params).id);
  if (!transcription) notFound();
  return <TranscriptionView transcription={transcription} />;
}
