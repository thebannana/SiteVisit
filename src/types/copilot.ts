import { Checklist } from "./checklist.types";

export type ItemStatus = "filled" | "missing" | "conflict" | "verified";

export type EvidenceRef =
  | {
      type: "photo";
      fileUrl: string;
      fileName: string;
      caption: string;
      qualityIssues?: string[]; // e.g. ["glare", "blurry", "finger_in_frame"]
    }
  | {
      type: "transcript";
      segmentIndex: number;
      timeSeconds: number;
      speaker: string;
      speakerRole: "Consultant" | "Homeowner";
      quote: string;
    }
  | {
      type: "voice_note";
      timestamp: string;
      quote: string;
    };

export interface FilledItemResult {
  itemId: string;
  status: ItemStatus;
  confidence: number; // 0.0 to 1.0
  // Radio -> single partId string | Checkbox -> partId[] | Freetext -> string
  value?: string | string[];
  // Image items map each ImagePart.id -> array of assigned photo URLs
  imageParts?: Record<string, string[]>;
  evidence: EvidenceRef[];
  conflictNote?: string; // Explains why photo vs transcript disagreed
  missingPrompt?: string; // Suggested SMS question to send homeowner
}

export interface PlannerFlag {
  id: string;
  level: "high" | "medium" | "low";
  category:
    | "meter_cabinet"
    | "asbestos"
    | "dimensions"
    | "heating"
    | "grid_rules";
  title: string;
  description: string;
  evidence: EvidenceRef[];
  regulationCheck?: {
    summary: string;
    sourceTitle: string;
    sourceUrl: string; // Populated by Tavily
  };
}

export interface CopilotRunResult {
  runId: string;
  checklistTemplate: Checklist;
  items: Record<string, FilledItemResult>; // keyed by item.id
  flags: PlannerFlag[];
  unassignedPhotos: { fileUrl: string; fileName: string; caption: string }[];
  stats: {
    filledCount: number;
    missingCount: number;
    conflictCount: number;
    durationMs: number;
  };
}
