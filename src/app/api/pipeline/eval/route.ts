import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/session";
import { z } from "zod";
import { runDeterministicChecks } from "@/eval/deterministicChecks";
import { scoreVisit, toAnalyticsShapes, type VisitScore } from "@/eval/scorer";
import { loadExampleChecklist, loadPhotoCatalog, loadVisitFixture, VISIT_IDS } from "@/eval/visits";
import { JUDGE_MODEL } from "@/lib/pipeline/geminiClient";
import { runSiteVisitPipeline, type StageTimings } from "@/lib/pipeline/runPipeline";
import { manifestsFromCatalog } from "@/lib/pipeline/visionTriage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

const querySchema = z.object({
  visit: z.enum(["all", ...VISIT_IDS]).default("all"),
  stage1: z.enum(["catalog", "live"]).default("catalog"),
  mode: z.enum(["full", "deterministic"]).default("full"),
  includeResults: z.enum(["0", "1"]).default("0"),
});

/**
 * GET /api/pipeline/eval?visit=all|visit-1|visit-2|visit-3&stage1=catalog|live&mode=full|deterministic&includeResults=0|1
 *
 * Runs the synthetic eval suite: deterministic checks (no Gemini) + the full pipeline on each
 * synthetic visit, scored against src/eval/visits/<id>/ground_truth.json.
 * stage1=catalog reuses src/eval/photo_catalog.json for Stage 1 (fast, repeatable); stage1=live
 * re-runs Gemini Vision on every photo. Disabled in production unless ENABLE_EVAL_ROUTE=true.
 */
export async function GET(req: Request) {
  const auth = await requireUser({ admin: true }); // signed-in users only
  if (auth instanceof NextResponse) return auth;

  if (process.env.NODE_ENV === "production" && process.env.ENABLE_EVAL_ROUTE !== "true") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const parsed = querySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query", details: z.flattenError(parsed.error) }, { status: 400 });
  }
  const { visit, stage1, mode, includeResults } = parsed.data;

  const checklist = await loadExampleChecklist();
  const deterministic = runDeterministicChecks(checklist);
  if (mode === "deterministic") {
    return NextResponse.json({
      generatedAt: new Date().toISOString(),
      deterministic,
      deterministicPassed: deterministic.every((c) => c.passed),
    });
  }

  const catalog = stage1 === "catalog" ? await loadPhotoCatalog() : [];
  const ids = visit === "all" ? [...VISIT_IDS] : [visit];

  const runs = await Promise.all(
    ids.map(async (visitId) => {
      try {
        const fixture = await loadVisitFixture(visitId);
        let precomputedPhotos;
        if (stage1 === "catalog") {
          const { manifests, uncatalogued } = manifestsFromCatalog(fixture.photoInputs, catalog);
          if (uncatalogued.length) throw new Error(`Photos missing from catalog: ${uncatalogued.map((p) => p.fileName).join(", ")}`);
          precomputedPhotos = manifests;
        }
        const out = await runSiteVisitPipeline({
          runId: `eval_${visitId}_${Date.now().toString(36)}`,
          checklistTemplate: checklist,
          photos: fixture.photoInputs,
          transcript: fixture.transcript,
          voiceNotes: fixture.voiceNotes,
          precomputedPhotos,
        });
        const score = scoreVisit({
          label: fixture.definition.label,
          checklist,
          groundTruth: fixture.groundTruth,
          result: out.result,
          speakerRoles: out.stage2Transcript.speakerRoles,
          transcript: fixture.transcript,
          photoInputs: fixture.photoInputs,
        });
        return { visitId, score, timings: out.timings, result: out.result, claims: out.stage2Transcript.claims.length };
      } catch (err) {
        console.error(`Eval ${visitId} failed:`, err);
        return { visitId, error: err instanceof Error ? err.message : String(err) };
      }
    })
  );

  const scores = runs.flatMap((r) => ("score" in r && r.score ? [r.score] : []));
  const timings = runs.flatMap((r) => ("timings" in r && r.timings ? [r.timings] : []));
  const avg = (f: (s: VisitScore) => number) => (scores.length ? scores.reduce((a, s) => a + f(s), 0) / scores.length : 0);

  const stageNames: [keyof StageTimings, string][] = [
    ["stage1VisionMs", stage1 === "catalog" ? "Vision Triage (cached)" : "Vision Triage"],
    ["stage2TranscriptMs", "Transcript Extractor"],
    ["stage3CrossCheckMs", "Cross-Check & Schema Mapper"],
    ["stage4EnrichmentMs", "Tavily + ClickHouse"],
  ];
  const pct = (xs: number[], p: number) => {
    if (!xs.length) return 0;
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))];
  };

  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    model: JUDGE_MODEL,
    stage1Mode: stage1,
    deterministic,
    deterministicPassed: deterministic.every((c) => c.passed),
    summary: {
      visits: scores.length,
      failedVisits: runs.filter((r) => "error" in r).map((r) => ({ visitId: r.visitId, error: (r as { error: string }).error })),
      precision: avg((s) => s.precision),
      recall: avg((s) => s.recall),
      fillRate: avg((s) => s.fillRate),
      hallucinationRate: avg((s) => s.hallucinationRate),
      flagRecall: avg((s) => s.flagRecall),
      speakerRoleAccuracy: avg((s) => s.speakerRoleAccuracy),
      trapPassRate: avg((s) => s.trapPassRate),
      overall: avg((s) => s.overall),
    },
    analytics: {
      ...toAnalyticsShapes(scores),
      stageLatency: stageNames.map(([key, stage]) => ({
        stage,
        p50Ms: pct(timings.map((t) => t[key]), 0.5),
        p95Ms: pct(timings.map((t) => t[key]), 0.95),
      })),
    },
    visits: runs.map((r) => ({
      visitId: r.visitId,
      ...("error" in r ? { error: r.error } : { score: r.score, timings: r.timings, claimsExtracted: r.claims }),
      ...(includeResults === "1" && "result" in r ? { result: r.result } : {}),
    })),
  });
}
