/**
 * src/app/api/integrations/analytics/route.ts
 *
 * GET /api/integrations/analytics
 *
 * Returns aggregated KPIs from ClickHouse (or local JSON fallback) for Tab 2.
 *
 * Response:
 *   200: AnalyticsKPIs (see src/lib/integrations/clickhouse.ts)
 *   500: { "error": string }
 *
 * POST /api/integrations/analytics
 *
 * Logs a CopilotRunResult to ClickHouse (called by pipeline after each run).
 *
 * Request body (JSON): CopilotRunResult
 *
 * Response:
 *   200: { "logged": true }
 *   400: { "error": string }
 *   500: { "error": string }
 */

import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/server/session";
import { z } from "zod";
import { getAnalyticsKPIs, logRunResult, reportRunPrefix } from "@/lib/integrations/clickhouse";
import { listReports } from "@/lib/server/reports";

// ---------------------------------------------------------------------------
// Minimal zod schema for CopilotRunResult (structural validation only —
// we trust the pipeline but still guard against garbage input)
// ---------------------------------------------------------------------------
const StatsSchema = z.object({
  filledCount: z.number().int().min(0),
  missingCount: z.number().int().min(0),
  conflictCount: z.number().int().min(0),
  durationMs: z.number().int().min(0),
});

const FlagSchema = z.object({
  id: z.string(),
  level: z.enum(["high", "medium", "low"]),
  category: z.enum([
    "meter_cabinet",
    "asbestos",
    "dimensions",
    "heating",
    "grid_rules",
  ]),
  title: z.string(),
  description: z.string(),
  evidence: z.array(z.unknown()),
  regulationCheck: z
    .object({
      summary: z.string(),
      sourceTitle: z.string(),
      sourceUrl: z.string(),
    })
    .optional(),
});

const RunResultSchema = z.object({
  runId: z.string().min(1),
  stats: StatsSchema,
  flags: z.array(FlagSchema),
  // We don't fully validate items/checklistTemplate here — too deep
  items: z.record(z.string(), z.unknown()).optional(),
  unassignedPhotos: z.array(z.unknown()).optional(),
});

// ---------------------------------------------------------------------------
// GET — fetch KPIs
// ---------------------------------------------------------------------------

export async function GET() {
  const auth = await requireUser({ admin: true }); // signed-in users only
  if (auth instanceof NextResponse) return auth;

  try {
    // Only runs of reports that still exist.
    const kpis = await getAnalyticsKPIs({ runIdPrefixes: listReports(auth).map((r) => reportRunPrefix(r.id)) });
    return NextResponse.json(kpis);
  } catch (err) {
    console.error("[Analytics] GET error:", err);
    return NextResponse.json(
      { error: "Failed to fetch KPIs" },
      { status: 500 }
    );
  }
}

// ---------------------------------------------------------------------------
// POST — log a run result
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  const auth = await requireUser(); // signed-in users only
  if (auth instanceof NextResponse) return auth;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = RunResultSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid run result" },
      { status: 400 }
    );
  }

  try {
    // We cast here because we have enough structural confidence after zod validation
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await logRunResult(parsed.data as any);
    return NextResponse.json({ logged: true });
  } catch (err) {
    console.error("[Analytics] POST error:", err);
    return NextResponse.json(
      { error: "Failed to log run" },
      { status: 500 }
    );
  }
}
