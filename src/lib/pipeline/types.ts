import type { Checklist } from "@/types/checklist.types";
import type { EvidenceRef, PlannerFlag } from "@/types/copilot";

export type PhotoCategory =
  | "roof_to_cover"
  | "roof_not_to_cover"
  | "roof_tile_closeup"
  | "scaffolding_area"
  | "meter_cabinet_open"
  | "meter_reading"
  | "service_connection_box"
  | "heating_system"
  | "heating_nameplate"
  | "indoor_unit_location"
  | "wall_penetration_inside"
  | "outdoor_unit_location"
  | "wall_penetration_outside"
  | "solar_thermal"
  | "power_of_attorney"
  | "other";

export interface PhotoInput {
  fileName: string;
  /** Public URL or local path under /demo-data/ if available */
  fileUrl?: string;
  /** Optional base64 image payload (without data: prefix) */
  base64?: string;
  mimeType?: string;
}

export interface PhotoQualityFlags {
  hasGlare: boolean;
  isBlurry: boolean;
  tooDark: boolean;
  fingerOrShadow: boolean;
  notes: string;
}

export interface PhotoManifest {
  photoIndex: number;
  fileName: string;
  fileUrl: string;
  category: PhotoCategory;
  secondaryCategories: PhotoCategory[];
  description: string;
  detectedTileType:
    | "Beaver tail"
    | "Flat tile"
    | "Pantile"
    | "Frankfurt pan tile"
    | "Other"
    | "None";
  ocrText: string[];
  hazards: string[];
  quality: PhotoQualityFlags;
  /** True when Gemini Vision failed for this photo after retries (photo is kept but unclassified). */
  analysisFailed?: boolean;
}

export interface TranscriptSegmentInput {
  timeSeconds: number;
  speaker: string;
  text: string;
}

export interface TranscriptInput {
  meetingName?: string;
  segments: TranscriptSegmentInput[];
}

export interface VoiceNoteInput {
  timestamp: string;
  quote: string;
}

export interface SpeakerRoleAssignment {
  speaker: string;
  role: "Consultant" | "Homeowner" | "ReferenceVideo" | "Other";
  rationale: string;
}

export interface ExtractedClaim {
  claimIndex: number;
  topic: string;
  domain: "pv" | "roof" | "meter" | "heating" | "building" | "grid" | "customer";
  normalizedValue: string;
  speaker: string;
  speakerRole: "Consultant" | "Homeowner";
  segmentIndex: number;
  timeSeconds: number;
  quote: string;
  confidence: number;
  isRoughGuess: boolean;
}

export interface TranscriptAnalysis {
  meetingName: string;
  speakerRoles: SpeakerRoleAssignment[];
  claims: ExtractedClaim[];
}

export interface PipelineRunRequest {
  checklistTemplate: Checklist;
  photos: PhotoInput[];
  transcript?: TranscriptInput;
  voiceNotes?: VoiceNoteInput[];
  runId?: string;
  /**
   * Optional cached Stage 1 output (e.g. from src/eval/photo_catalog.json). When given,
   * Stage 1 skips live Gemini Vision calls; used by the eval suite for fast, repeatable runs.
   */
  precomputedPhotos?: PhotoManifest[];
}

export interface Stage4HooksResult {
  flags: PlannerFlag[];
  clickhouseLogged: boolean;
}

export type { EvidenceRef };
