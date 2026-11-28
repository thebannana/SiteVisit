/**
 * One-off photo catalog: classifies every image in public/demo-data/images with Gemini Vision and
 * writes src/eval/photo_catalog.json (used to build the eval visits and as cached Stage 1 output).
 *
 *   node --env-file=.env.local src/eval/catalogImages.mjs
 */
import fs from "node:fs/promises";
import path from "node:path";
import { GoogleGenAI, Type } from "@google/genai";

const IMAGES_DIR = path.resolve(process.cwd(), "public/demo-data/images");
const OUTPUT_PATH = path.resolve(process.cwd(), "src/eval/photo_catalog.json");
const CONCURRENCY = 6;
const MODEL_ID = "gemini-3.8-flash";

const CATEGORIES = [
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

const catalogResponseSchema = {
  type: Type.OBJECT,
  properties: {
    category: { type: Type.STRING, enum: CATEGORIES },
    secondaryCategories: {
      type: Type.ARRAY,
      items: { type: Type.STRING, enum: CATEGORIES },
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

async function analyzeOne(ai, fileName) {
  const filePath = path.join(IMAGES_DIR, fileName);
  const buffer = await fs.readFile(filePath);
  const base64 = buffer.toString("base64");

  const prompt = `You are inspecting a technical site visit photo for a solar PV & heat pump installer (Reonic).
Classify strictly from pixels (ignore filename).
1. Choose the single best primary category and any applicable secondaryCategories.
2. Describe clearly what is visible (roof type, tile shape, meter cabinet age/slots/fuses, meter type digital vs Ferraris spinning disc, boiler brand/model/nameplate, indoor/outdoor mounting area, wall core-hole marker, solar thermal collectors, etc.).
3. Transcribe ALL readable OCR text verbatim (meter serial numbers like 1ESY..., 1EBZ..., 1EMH..., 1ITR..., 1.8.0 / 2.8.0 kWh readings, boiler brand/year/kW, warning stickers).
4. List technical hazards if visible (e.g. old_meter_cabinet, screw_fuses, wooden_meter_board, no_free_meter_slot, corrugated_asbestos_roof, drainage_shaft_nearby, roof_obstacles_dormers_chimney, narrow_access, low_ceiling).
5. Evaluate photo quality strictly: glare/reflections on glass, blur/out of focus, too dark/underexposed, finger/hand/heavy shadow obstructing subject.`;

  const response = await ai.models.generateContent({
    model: MODEL_ID,
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType: "image/jpeg", data: base64 } },
          { text: prompt },
        ],
      },
    ],
    config: {
      responseMimeType: "application/json",
      responseSchema: catalogResponseSchema,
      temperature: 0.1,
    },
  });

  const parsed = JSON.parse(response.text || "{}");
  return {
    fileName,
    fileUrl: `/demo-data/images/${fileName}`,
    ...parsed,
  };
}

async function runPool(items, limit, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;

  async function runNext() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx], idx);
      console.log(`[${idx + 1}/${items.length}] ${items[idx]} -> ${results[idx].category}`);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runNext));
  return results;
}

async function main() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is missing in environment");
  }

  const ai = new GoogleGenAI({ apiKey });
  const entries = await fs.readdir(IMAGES_DIR, { withFileTypes: true });
  const imageFiles = entries
    .filter(
      (e) =>
        e.isFile() &&
        !e.name.startsWith("._") &&
        !e.name.includes("__MACOSX") &&
        /\.(jpe?g|png|webp)$/i.test(e.name)
    )
    .map((e) => e.name)
    .sort();

  console.log(`Cataloging ${imageFiles.length} images with ${MODEL_ID} (concurrency=${CONCURRENCY})...`);
  const catalog = await runPool(imageFiles, CONCURRENCY, (name) => analyzeOne(ai, name));

  await fs.writeFile(
    OUTPUT_PATH,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        model: MODEL_ID,
        count: catalog.length,
        images: catalog,
      },
      null,
      2
    )
  );
  console.log(`Saved catalog to ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
