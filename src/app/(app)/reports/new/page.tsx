import { NewVisitStepper } from "@/components/NewVisitStepper";

/** ?transcription=<id> preselects one of the user's recorded transcriptions (from the Transcriptions tab). */
export default async function NewReportPage({ searchParams }: { searchParams: Promise<{ transcription?: string }> }) {
  const { transcription } = await searchParams;
  return <NewVisitStepper initialTranscriptionId={typeof transcription === "string" ? transcription.slice(0, 100) : undefined} />;
}
