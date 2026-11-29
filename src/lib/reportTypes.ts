// Shapes shared by the report API routes and the UI (safe to import on the client).
import type { Checklist } from "@/types/checklist.types";
import type { CopilotRunResult, FilledItemResult } from "@/types/copilot";

export type ReportStatus = "draft" | "closed";

export type TranscriptSegment = { timeSeconds: number; speaker: string; text: string };
export type Transcript = { meetingName?: string; segments: TranscriptSegment[] };
export type VoiceNote = { timestamp: string; quote: string };

export type StoredPhoto = { fileName: string; url: string; size: number };

export type SignerRole = "consultant" | "customer" | "other";

export type SignatureEntry = {
  signedAt: string;
  signerName: string;
  /** Missing on signatures recorded before roles were stored. */
  signerRole?: SignerRole;
  phoneHint: string;
  segmentKey: string;
};

export type ReportEventType = "signed" | "closed" | "reopened";

export type ReportEvent = {
  id: string;
  type: ReportEventType;
  actorName: string;
  reason: string | null;
  /** signed: { signerName, signerRole, fields: string[] }; reopened: { previousSignatures: SignatureEntry[] } */
  details: Record<string, unknown> | null;
  createdAt: number;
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
  /** Audit trail, oldest first. */
  events: ReportEvent[];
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
