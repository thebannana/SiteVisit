import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/session";
import { z } from "zod";
import type { Checklist } from "@/types/checklist.types";
import { runSiteVisitPipeline } from "@/lib/pipeline/runPipeline";
import { createHttpStage4Hooks } from "@/lib/pipeline/stage4Hooks";
import type { PhotoInput } from "@/lib/pipeline/types";
import { loadVisitFixture } from "@/eval/visits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_PHOTOS = 80;
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

// --- zod schemas (structural validation of Reonic's Checklist; item-specific fields pass through)

const conditionalActionSchema = z.object({
  action: z.enum(["show", "hide"]),
  condition: z.object({
    type: z.literal("partFilled"),
    filled: z.boolean(),
    itemId: z.string().min(1),
    partId: z.string().min(1),
  }),
});

const itemSchema = z
  .object({
    id: z.string().min(1),
    type: z.enum([
      "Checkbox",
      "Radio",
      "Image",
      "Freetext",
      "Signature",
      "Title",
      "Description",
      "PlannedLayout",
      "Datasheets",
      "ComponentList",
      "CircuitPlan",
    ]),
    conditionalAction: conditionalActionSchema.optional(),
    parts: z.array(z.object({ id: z.string().min(1) }).passthrough()).optional(),
  })
  .passthrough()
  .refine((it) => !["Checkbox", "Radio", "Image"].includes(it.type) || Array.isArray(it.parts), {
    message: "Checkbox, Radio and Image items need parts[]",
  });

const checklistSchema = z.object({
  name: z.string().optional(),
  type: z.string().min(1),
  blocks: z
    .array(
      z
        .object({
          name: z.string(),
          conditionalAction: conditionalActionSchema.optional(),
          segments: z.array(
            z
              .object({
                name: z.string(),
                conditionalAction: conditionalActionSchema.optional(),
                items: z.array(itemSchema),
              })
              .passthrough()
          ),
        })
        .passthrough()
    )
    .min(1),
});

const photoInputSchema = z.object({
  fileName: z.string().min(1).max(300),
  fileUrl: z.string().max(2000).optional(),
  base64: z.string().optional(),
  mimeType: z.string().max(100).optional(),
});

const transcriptSchema = z.object({
  meetingName: z.string().optional(),
  segments: z.array(
    z.object({
      timeSeconds: z.number(),
      speaker: z.string(),
      text: z.string(),
    })
  ),
});

const voiceNoteSchema = z.object({ timestamp: z.string(), quote: z.string() });

const pipelineRequestSchema = z.object({
  runId: z.string().max(100).optional(),
  visitId: z.string().max(50).optional(),
  checklistTemplate: checklistSchema.optional(),
  photos: z.array(photoInputSchema).max(MAX_PHOTOS).default([]),
  transcript: transcriptSchema.optional(),
  voiceNotes: z.array(voiceNoteSchema).max(200).optional(),
});

type PipelineRequestBody = z.input<typeof pipelineRequestSchema>;

function parseJsonField(value: FormDataEntryValue | null, field: string): unknown {
  if (value === null) return undefined;
  if (typeof value !== "string") throw new Error(`Form field "${field}" must be a JSON string.`);
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`Form field "${field}" is not valid JSON.`);
  }
}

/**
 * Accepts Person 1's multipart FormData: visitId?, checklist (JSON string), transcript (JSON string),
 * voiceNotes? (JSON string), photos (File[]). Uploaded files have no public URL, so their fileUrl
 * is "upload://<fileName>" (the UI maps it back to its object URL by name).
 */
async function readMultipart(req: Request): Promise<PipelineRequestBody> {
  const form = await req.formData();
  const photos: PhotoInput[] = [];
  for (const entry of form.getAll("photos")) {
    if (typeof entry === "string") continue;
    if (entry.size > MAX_PHOTO_BYTES) throw new Error(`Photo "${entry.name}" exceeds 15 MB.`);
    const buf = Buffer.from(await entry.arrayBuffer());
    photos.push({
      fileName: entry.name,
      fileUrl: `upload://${entry.name}`,
      base64: buf.toString("base64"),
      mimeType: entry.type || undefined,
    });
  }
  return {
    runId: (form.get("runId") as string | null) ?? undefined,
    visitId: (form.get("visitId") as string | null) ?? undefined,
    checklistTemplate: parseJsonField(form.get("checklist"), "checklist") as PipelineRequestBody["checklistTemplate"],
    transcript: parseJsonField(form.get("transcript"), "transcript") as PipelineRequestBody["transcript"],
    voiceNotes: parseJsonField(form.get("voiceNotes"), "voiceNotes") as PipelineRequestBody["voiceNotes"],
    photos,
  };
}

async function loadDefaultChecklist(): Promise<Checklist> {
  const file = path.join(process.cwd(), "public", "demo-data", "checklist.example.en.json");
  return JSON.parse(await fs.readFile(file, "utf8")) as Checklist;
}

/**
 * POST /api/pipeline/run — runs Stages 1-4 and returns CopilotRunResult (+ meta).
 * Body: application/json `{ checklistTemplate?, photos[], transcript?, voiceNotes?, visitId?, runId? }`
 * or multipart/form-data (see readMultipart). If no photos are sent and visitId names an eval
 * fixture (visit-1/2/3), that visit's demo photo set is used.
 */
export async function POST(req: Request) {
  const auth = await requireUser(); // signed-in users only
  if (auth instanceof NextResponse) return auth;

  let body: PipelineRequestBody;
  try {
    const contentType = req.headers.get("content-type") ?? "";
    body = contentType.includes("multipart/form-data") ? await readMultipart(req) : await req.json();
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not read request body" },
      { status: 400 }
    );
  }

  const parsed = pipelineRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid pipeline request payload", details: z.flattenError(parsed.error) },
      { status: 400 }
    );
  }

  try {
    const data = parsed.data;
    let photos: PhotoInput[] = data.photos;
    let transcript = data.transcript;
    let voiceNotes = data.voiceNotes;

    if (data.visitId) {
      const fixture = await loadVisitFixture(data.visitId).catch(() => null);
      if (fixture) {
        if (photos.length === 0) photos = fixture.photoInputs;
        transcript = transcript ?? fixture.transcript;
        voiceNotes = voiceNotes ?? fixture.voiceNotes;
      }
    }

    const checklistTemplate = (data.checklistTemplate as Checklist | undefined) ?? (await loadDefaultChecklist());
    const origin = new URL(req.url).origin;

    const { result, stage1Photos, stage2Transcript, timings } = await runSiteVisitPipeline(
      {
        runId: data.runId,
        checklistTemplate,
        photos,
        transcript,
        voiceNotes,
      },
      createHttpStage4Hooks(origin, data.visitId)
    );

    return NextResponse.json({
      ...result,
      meta: {
        visitId: data.visitId ?? null,
        photosReceived: photos.length,
        photosAnalyzed: stage1Photos.length,
        photosIgnoredAsJunk: photos.length - stage1Photos.length,
        speakerRoles: stage2Transcript.speakerRoles,
        claimsExtracted: stage2Transcript.claims.length,
        timings,
      },
    });
  } catch (err) {
    console.error("POST /api/pipeline/run error:", err);
    // Details stay in the server log; the client only gets a generic message.
    return NextResponse.json({ error: "Unexpected pipeline execution error" }, { status: 500 });
  }
}
