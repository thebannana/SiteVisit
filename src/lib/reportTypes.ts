// Shapes shared by the report API routes and the UI (safe to import on the client).
import type { Checklist } from "@/types/checklist.types";
import type { CopilotRunResult, FilledItemResult } from "@/types/copilot";

export type ReportStatus = "draft" | "closed";

export type TranscriptSegment = { timeSeconds: number; speaker: string; text: string };
export type Transcript = { meetingName?: string; segments: TranscriptSegment[] };
export type VoiceNote = { timestamp: string; quote: string };

export type StoredPhoto = { fileName: string; url: string; size: number };

export type SignatureEntry = {
  signedAt: string;
  signerName: string;
  phoneHint: string;
  segmentKey: string;
};

export type StatusCounts = { filled: number; verified: number; conflict: number; missing: number; total: number };

export type ReportSummary = {
  id: string;
  title: string;
  status: ReportStatus;
  ownerName: string;
  createdAt: number;
  updatedAt: number;
  closedAt: number | null;
  hasResult: boolean;
  runError: string | null;
  counts: StatusCounts;
  signaturesDone: number;
  signaturesRequired: number;
};

export type ReportDetail = ReportSummary & {
  ownerId: string;
  checklist: Checklist;
  transcript: Transcript | null;
  voiceNotes: VoiceNote[];
  photos: StoredPhoto[];
  result: CopilotRunResult | null;
  items: Record<string, FilledItemResult>;
  signatures: Record<string, SignatureEntry>;
};

export type ItemChange = { value?: string | string[] | null; imageParts?: Record<string, string[]> };

/** A conversation recorded in the app and transcribed by Gemini (same Transcript shape as an imported file). */
export type TranscriptionSummary = {
  id: string;
  title: string;
  summary: string;
  language: string | null;
  durationMs: number;
  createdAt: number;
  segmentCount: number;
  speakerCount: number;
};
export type TranscriptionDetail = TranscriptionSummary & { transcript: Transcript };

export type ChecklistOption ={ id: string; name: string; builtIn: boolean; createdAt: number | null; blocks: number };
