import fs from "node:fs/promises";
import path from "node:path";
import type { Checklist } from "@/types/checklist.types";
import type { PhotoCatalogEntry } from "@/lib/pipeline/visionTriage";
import type { PhotoInput, TranscriptInput, VoiceNoteInput } from "@/lib/pipeline/types";
import type { GroundTruth } from "./scorer";

/**
 * A synthetic site visit: one real Reonic transcript + a hand-picked photo subset from
 * public/demo-data/images (chosen with src/eval/photo_catalog.json) + deliberate traps.
 */
export interface VisitDefinition {
  visitId: string;
  label: string;
  transcriptFile: string;
  /** Basenames in public/demo-data/images */
  photos: string[];
  /** Fake macOS-junk paths that must be filtered by Trap 1 (they do not exist on disk). */
  junkFiles: string[];
  voiceNotes?: VoiceNoteInput[];
  notes?: string;
}

export interface LoadedVisit {
  definition: VisitDefinition;
  transcript: TranscriptInput;
  voiceNotes: VoiceNoteInput[];
  /** Real photos + junk entries, in a shuffled-but-stable order (as an upload would arrive). */
  photoInputs: PhotoInput[];
  groundTruth: GroundTruth;
}

export const VISIT_IDS = ["visit-1", "visit-2", "visit-3"] as const;

const ROOT = process.cwd();
const VISITS_DIR = path.join(ROOT, "src", "eval", "visits");
const DEMO_DIR = path.join(ROOT, "public", "demo-data");

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await fs.readFile(file, "utf8")) as T;
}

export async function loadVisitFixture(visitId: string): Promise<LoadedVisit> {
  if (!/^visit-\d+$/.test(visitId)) throw new Error(`Unknown visit id: ${visitId}`);
  const dir = path.join(VISITS_DIR, visitId);
  const definition = await readJson<VisitDefinition>(path.join(dir, "visit.json"));
  const groundTruth = await readJson<GroundTruth>(path.join(dir, "ground_truth.json"));
  const transcript = await readJson<TranscriptInput>(path.join(DEMO_DIR, path.basename(definition.transcriptFile)));

  const real: PhotoInput[] = definition.photos.map((name) => ({
    fileName: name,
    fileUrl: `/demo-data/images/${name}`,
    mimeType: "image/jpeg",
  }));
  const junk: PhotoInput[] = definition.junkFiles.map((name) => ({
    fileName: name,
    fileUrl: `/demo-data/images/${path.posix.basename(name)}`,
    mimeType: "image/jpeg",
  }));
  // Interleave junk between real photos, like an unzipped macOS archive would list them.
  const photoInputs: PhotoInput[] = [];
  real.forEach((p, i) => {
    photoInputs.push(p);
    if (junk[i]) photoInputs.push(junk[i]);
  });
  photoInputs.push(...junk.slice(real.length));

  return {
    definition,
    transcript,
    voiceNotes: definition.voiceNotes ?? [],
    photoInputs,
    groundTruth,
  };
}

export async function loadExampleChecklist(): Promise<Checklist> {
  return readJson<Checklist>(path.join(DEMO_DIR, "checklist.example.en.json"));
}

export async function loadPhotoCatalog(): Promise<PhotoCatalogEntry[]> {
  const data = await readJson<{ images: PhotoCatalogEntry[] }>(path.join(ROOT, "src", "eval", "photo_catalog.json"));
  return data.images;
}
