import crypto from "node:crypto";
import type { CopilotRunResult } from "@/types/copilot";
import { runCrossCheckMapper } from "./crossCheckMapper";
import {
  runStage4EnrichmentAndTelemetry,
  type Stage4Options,
} from "./stage4Hooks";
import { runTranscriptAnalysis } from "./transcriptAnalyzer";
import type {
  PhotoManifest,
  PipelineRunRequest,
  TranscriptAnalysis,
} from "./types";
import { runVisionTriage } from "./visionTriage";

export interface StageTimings {
  stage1VisionMs: number;
  stage2TranscriptMs: number;
  stage3CrossCheckMs: number;
  stage4EnrichmentMs: number;
}

export interface FullPipelineOutput {
  result: CopilotRunResult;
  stage1Photos: PhotoManifest[];
  stage2Transcript: TranscriptAnalysis;
  timings: StageTimings;
}

async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const t0 = Date.now();
  const value = await fn();
  return [value, Date.now() - t0];
}

/**
 * Executes all 4 stages of the Reonic Site Visit Copilot pipeline:
 * 1. Vision Triage (concurrent Gemini Vision + quality checks; or cached manifests)
 * 2. Transcript Role & Fact Extraction (Consultant vs Homeowner)
 * 3. Cross-Check Judge & Schema Mapper (short-ID UUID mapping, ConditionalAction, conflicts, flags)
 * 4. Regulatory Grounding (Tavily) + Telemetry (ClickHouse), both optional with fallbacks
 */
export async function runSiteVisitPipeline(
  input: PipelineRunRequest,
  stage4Hooks?: Stage4Options
): Promise<FullPipelineOutput> {
  const startedAtMs = Date.now();
  const runId = input.runId ?? `run_${crypto.randomUUID().slice(0, 8)}`;

  // Stage 1 (Vision) and Stage 2 (Transcript) are independent: run them in parallel.
  const [[stage1Photos, stage1VisionMs], [stage2Transcript, stage2TranscriptMs]] = await Promise.all([
    timed(() =>
      input.precomputedPhotos
        ? Promise.resolve(input.precomputedPhotos)
        : runVisionTriage(input.photos, 6)
    ),
    timed(() => runTranscriptAnalysis(input.transcript, input.voiceNotes ?? [])),
  ]);

  const [draftResult, stage3CrossCheckMs] = await timed(() =>
    runCrossCheckMapper({
      runId,
      checklistTemplate: input.checklistTemplate,
      photos: stage1Photos,
      transcript: stage2Transcript,
      voiceNotes: input.voiceNotes ?? [],
      startedAtMs,
    })
  );

  const [finalResult, stage4EnrichmentMs] = await timed(() =>
    runStage4EnrichmentAndTelemetry(draftResult, stage4Hooks)
  );

  finalResult.stats.durationMs = Date.now() - startedAtMs;

  return {
    result: finalResult,
    stage1Photos,
    stage2Transcript,
    timings: { stage1VisionMs, stage2TranscriptMs, stage3CrossCheckMs, stage4EnrichmentMs },
  };
}
