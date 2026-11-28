import fs from "node:fs/promises";
import path from "node:path";
import { Type } from "@google/genai";
import { generateStructured, runWithConcurrency, VISION_MODEL, VISION_THINKING } from "./geminiClient";
import type { PhotoCategory, PhotoInput, PhotoManifest } from "./types";

const PHOTO_CATEGORIES: PhotoCategory[] = [
  "roof_to_cover",
  "roof_not_to_cover",
  "roof_tile_closeup",
  "scaffolding_area",
  "meter_cabinet_open",
  "meter_reading",
  "service_connection_box",
  "heating_system",
  "heating_nameplate",
  "indoor_unit_location",
  "wall_penetration_inside",
  "outdoor_unit_location",
  "wall_penetration_outside",
  "solar_thermal",
  "power_of_attorney",
  "other",
];

const visionResponseSchema = {
  type: Type.OBJECT,
  properties: {
    category: { type: Type.STRING, enum: PHOTO_CATEGORIES },
    secondaryCategories: {
      type: Type.ARRAY,
      items: { type: Type.STRING, enum: PHOTO_CATEGORIES },
    },
    description: { type: Type.STRING },
    detectedTileType: {
      type: Type.STRING,
      enum: ["Beaver tail", "Flat tile", "Pantile", "Frankfurt pan tile", "Other", "None"],
    },
    ocrText: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    hazards: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    quality: {
      type: Type.OBJECT,
      properties: {
        hasGlare: { type: Type.BOOLEAN },
        isBlurry: { type: Type.BOOLEAN },
        tooDark: { type: Type.BOOLEAN },
        fingerOrShadow: { type: Type.BOOLEAN },
        notes: { type: Type.STRING },
      },
      required: ["hasGlare", "isBlurry", "tooDark", "fingerOrShadow", "notes"],
    },
  },
  required: [
    "category",
    "secondaryCategories",
    "description",
    "detectedTileType",
    "ocrText",
    "hazards",
    "quality",
  ],
};

const VALID_EXT_RE = /\.(jpe?g|png|webp|gif)$/i;

/**
 * Trap 1 guard: filters out macOS zip junk (`__MACOSX`, `._*`) and non-image files.
 */
export function filterValidPhotos(photos: PhotoInput[]): PhotoInput[] {
  return photos.filter((p) => {
    const base = path.posix.basename(p.fileName.replace(/\\/g, "/"));
    const normalized = p.fileName.replace(/\\/g, "/");
    if (
      normalized.includes("__MACOSX") ||
      base.startsWith("._") ||
      base === ".DS_Store"
    ) {
      return false;
    }
    if (p.mimeType && !p.mimeType.startsWith("image/")) {
      return false;
    }
    return p.base64 ? true : VALID_EXT_RE.test(base);
  });
}

function inferMimeType(fileName: string, provided?: string): string {
  if (provided && provided.startsWith("image/")) return provided;
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

async function resolveBase64(photo: PhotoInput): Promise<{ base64: string; mimeType: string }> {
  if (photo.base64) {
    const dataUrlMatch = /^data:([^;]+);base64,(.+)$/i.exec(photo.base64.trim());
    if (dataUrlMatch) {
      return { base64: dataUrlMatch[2], mimeType: dataUrlMatch[1] };
    }
    return {
      base64: photo.base64,
      mimeType: inferMimeType(photo.fileName, photo.mimeType),
    };
  }

  if (photo.fileUrl) {
    const publicDir = path.resolve(process.cwd(), "public");
    const rel = photo.fileUrl.replace(/^\/+/, "");
    const resolved = path.resolve(publicDir, rel);
    if (!resolved.startsWith(publicDir + path.sep)) {
      throw new Error(`Invalid photo path outside public directory: ${photo.fileUrl}`);
    }
    const buf = await fs.readFile(resolved);
    return {
      base64: buf.toString("base64"),
      mimeType: inferMimeType(photo.fileName, photo.mimeType),
    };
  }

  throw new Error(`Photo "${photo.fileName}" has neither base64 data nor a fileUrl.`);
}

/**
 * Stage 1: Concurrent Gemini Vision triage & photo quality check (concurrency limit = 6).
 * Classifies strictly from pixels (filenames are ignored in the prompt).
 */
export async function runVisionTriage(
  rawPhotos: PhotoInput[],
  concurrency = 6
): Promise<PhotoManifest[]> {
  const validPhotos = filterValidPhotos(rawPhotos);
  if (validPhotos.length === 0) return [];

  const prompt = `You are Stage 1 (Vision Triage) for a solar PV & heat pump technical site visit.
Analyze ONLY the pixels of this photo (do NOT guess from filenames).
Return structured JSON with:
1. category + secondaryCategories: classify what this photo documents (roof to cover, roof not to cover like north/shaded garage/dormer, roof tile close-up, scaffolding area, open meter cabinet, close-up meter reading 1.8.0/2.8.0, closed service connection box, existing heating system, boiler nameplate, indoor unit spot, wall penetration inside/outside, outdoor unit location, solar thermal collectors, power of attorney, or other).
2. description: concise factual visual summary (mention number of visible meters, digital vs spinning disc Ferraris meter, tile profile, ceiling/clearance cues, surroundings).
3. detectedTileType: identify tile profile if visible (Frankfurt pan tile = concrete S-profile interlocking tile; Beaver tail = flat rounded-end clay tile; Pantile = curved clay S-tile; Flat tile = flat interlocking).
4. ocrText: transcribe ALL readable serial numbers (1ESY..., 1EBZ..., 1EMH..., 1ITR...), 1.8.0/2.8.0 kWh readings, boiler brand/model/year/kW, and warning stickers verbatim.
5. hazards: flag visible technical risks such as old_meter_cabinet, screw_fuses, wooden_meter_board, no_free_meter_slot, corrugated_asbestos_roof, drainage_shaft_nearby, roof_obstacles_dormers_chimney, tight_clearance, low_ceiling, water_damage.
6. quality: evaluate hasGlare (reflections hiding meter/glass), isBlurry (out of focus/unreadable text), tooDark (underexposed), fingerOrShadow (finger, hand, or heavy shadow obstructing subject), and short notes.`;

  return runWithConcurrency(validPhotos, concurrency, async (photo, idx) => {
    const fileUrl = photo.fileUrl ?? `/demo-data/images/${path.posix.basename(photo.fileName)}`;
    try {
      const { base64, mimeType } = await resolveBase64(photo);
      type VisionRaw = Omit<PhotoManifest, "photoIndex" | "fileName" | "fileUrl">;
      const parsed = await generateStructured<VisionRaw>({
        model: VISION_MODEL,
        parts: [{ inlineData: { mimeType, data: base64 } }, { text: prompt }],
        responseSchema: visionResponseSchema,
        label: `vision:${photo.fileName}`,
        thinkingLevel: VISION_THINKING,
      });
      return { photoIndex: idx, fileName: photo.fileName, fileUrl, ...parsed };
    } catch (err) {
      // One bad photo must not sink the whole run: keep it, unclassified, so Stage 3 lists it as unassigned.
      console.error(`Stage 1 vision failed for ${photo.fileName}:`, err);
      return {
        photoIndex: idx,
        fileName: photo.fileName,
        fileUrl,
        category: "other",
        secondaryCategories: [],
        description: "Photo could not be analysed automatically.",
        detectedTileType: "None",
        ocrText: [],
        hazards: [],
        quality: { hasGlare: false, isBlurry: false, tooDark: false, fingerOrShadow: false, notes: "analysis_failed" },
        analysisFailed: true,
      } satisfies PhotoManifest;
    }
  });
}

/** Shape of one entry in src/eval/photo_catalog.json (written by src/eval/catalogImages.mjs). */
export type PhotoCatalogEntry = Omit<PhotoManifest, "photoIndex">;

/**
 * Builds Stage 1 manifests from a cached photo catalog instead of calling Gemini Vision.
 * Applies the same Trap 1 junk filter; photos missing from the catalog are skipped and returned in `uncatalogued`.
 */
export function manifestsFromCatalog(
  rawPhotos: PhotoInput[],
  catalog: PhotoCatalogEntry[]
): { manifests: PhotoManifest[]; uncatalogued: PhotoInput[] } {
  const byName = new Map(catalog.map((c) => [path.posix.basename(c.fileName), c]));
  const manifests: PhotoManifest[] = [];
  const uncatalogued: PhotoInput[] = [];
  for (const photo of filterValidPhotos(rawPhotos)) {
    const entry = byName.get(path.posix.basename(photo.fileName.replace(/\\/g, "/")));
    if (!entry) {
      uncatalogued.push(photo);
      continue;
    }
    manifests.push({
      ...entry,
      photoIndex: manifests.length,
      fileName: photo.fileName,
      fileUrl: photo.fileUrl ?? entry.fileUrl,
    });
  }
  return { manifests, uncatalogued };
}
