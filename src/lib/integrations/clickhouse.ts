/**
 * src/lib/integrations/clickhouse.ts
 *
 * ClickHouse Telemetry & Eval Store — Agent 3 (Partner Integrations)
 *
 * Uses @clickhouse/client to:
 *   1. Log CopilotRunResult summaries to `copilot_runs` table
 *   2. Log synthetic benchmark results to `eval_results` table
 *   3. Return aggregated KPIs for Tab 2 analytics
 *
 * DEMO_FALLBACK: Uses a local JSON file mirror when CLICKHOUSE_URL is absent
 * or the connection fails.
 *
 * Exports:
 *   logRunResult(result: CopilotRunResult): Promise<void>
 *   logEvalResult(eval: EvalResult): Promise<void>
 *   getAnalyticsKPIs(): Promise<AnalyticsKPIs>
 */

import { createClient, type ClickHouseClient } from "@clickhouse/client";
import fs from "fs";
import path from "path";
import type { CopilotRunResult } from "@/types/copilot";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface EvalResult {
  evalId: string;
  runId: string;
  stageName: string;
  scoreAccuracy: number; // 0.0 – 1.0
  scoreCompleteness: number; // 0.0 – 1.0
  durationMs: number;
  notes?: string;
  createdAt?: string;
}

export interface AnalyticsKPIs {
  totalRuns: number;
  avgFilledCount: number;
  avgMissingCount: number;
  avgConflictCount: number;
  avgDurationMs: number;
  avgAccuracy: number;
  avgCompleteness: number;
  topFlagCategories: Array<{ category: string; count: number }>;
  recentRuns: Array<{
    runId: string;
    filledCount: number;
    missingCount: number;
    conflictCount: number;
    durationMs: number;
    createdAt: string;
  }>;
  source: "clickhouse" | "local_fallback";
}

// ---------------------------------------------------------------------------
// Local JSON mirror (fallback store)
// ---------------------------------------------------------------------------

const FALLBACK_DIR = path.join(process.cwd(), ".clickhouse_fallback");
const RUNS_FILE = path.join(FALLBACK_DIR, "runs.jsonl");
const EVALS_FILE = path.join(FALLBACK_DIR, "evals.jsonl");

function ensureFallbackDir() {
  if (!fs.existsSync(FALLBACK_DIR)) fs.mkdirSync(FALLBACK_DIR, { recursive: true });
}

function appendJsonl(filePath: string, record: Record<string, unknown>) {
  ensureFallbackDir();
  fs.appendFileSync(filePath, JSON.stringify(record) + "\n", "utf8");
}

function readJsonl<T>(filePath: string): T[] {
  if (!fs.existsSync(filePath)) return [];
  return fs
    .readFileSync(filePath, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line) as T;
      } catch {
        return null;
      }
    })
    .filter((x): x is T => x !== null);
}

// ---------------------------------------------------------------------------
// ClickHouse client singleton
// ---------------------------------------------------------------------------

let _client: ClickHouseClient | null = null;

function isDemoMode(): boolean {
  return (
    process.env.DEMO_FALLBACK === "true" ||
    !process.env.CLICKHOUSE_URL ||
    process.env.CLICKHOUSE_URL.trim() === ""
  );
}

async function getClient(): Promise<ClickHouseClient | null> {
  if (isDemoMode()) return null;
  if (_client) return _client;

  const database = process.env.CLICKHOUSE_DATABASE || "reonic_copilot";
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(database)) throw new Error("CLICKHOUSE_DATABASE must be a plain identifier.");
  const connection = {
    url: process.env.CLICKHOUSE_URL!,
    username: process.env.CLICKHOUSE_USER ?? "default",
    password: process.env.CLICKHOUSE_PASSWORD ?? "",
  };

  // Ensure the database exists (a fresh ClickHouse Cloud service only has `default`).
  const bootstrap = createClient(connection);
  try {
    await bootstrap.command({ query: `CREATE DATABASE IF NOT EXISTS ${database}` });
  } finally {
    await bootstrap.close();
  }

  const client = createClient({ ...connection, database });

  // Ensure tables exist
  await client.command({
    query: `
      CREATE TABLE IF NOT EXISTS copilot_runs (
        run_id        String,
        filled_count  UInt32,
        missing_count UInt32,
        conflict_count UInt32,
        duration_ms   UInt32,
        flag_count    UInt32,
        flag_categories String,
        created_at    DateTime DEFAULT now()
      ) ENGINE = MergeTree()
      ORDER BY (created_at, run_id)
    `,
  });

  await client.command({
    query: `
      CREATE TABLE IF NOT EXISTS eval_results (
        eval_id           String,
        run_id            String,
        stage_name        String,
        score_accuracy    Float32,
        score_completeness Float32,
        duration_ms       UInt32,
        notes             String,
        created_at        DateTime DEFAULT now()
      ) ENGINE = MergeTree()
      ORDER BY (created_at, eval_id)
    `,
  });

  _client = client; // cache only once setup succeeded
  return _client;
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

/**
 * Logs a CopilotRunResult summary row to ClickHouse (or local JSONL fallback).
 */
export async function logRunResult(result: CopilotRunResult): Promise<void> {
  const row = {
    run_id: result.runId,
    filled_count: result.stats.filledCount,
    missing_count: result.stats.missingCount,
    conflict_count: result.stats.conflictCount,
    duration_ms: result.stats.durationMs,
    flag_count: result.flags.length,
    flag_categories: result.flags.map((f) => f.category).join(","),
    created_at: new Date().toISOString().replace("T", " ").slice(0, 19),
  };

  try {
    const client = await getClient();
    if (!client) {
      appendJsonl(RUNS_FILE, row);
      return;
    }
    await client.insert({
      table: "copilot_runs",
      values: [row],
      format: "JSONEachRow",
    });
  } catch (err) {
    console.error("[ClickHouse] logRunResult failed, using local fallback:", err);
    appendJsonl(RUNS_FILE, row);
  }
}

/**
 * Logs a synthetic evaluation benchmark result.
 */
export async function logEvalResult(evalResult: EvalResult): Promise<void> {
  const row = {
    eval_id: evalResult.evalId,
    run_id: evalResult.runId,
    stage_name: evalResult.stageName,
    score_accuracy: evalResult.scoreAccuracy,
    score_completeness: evalResult.scoreCompleteness,
    duration_ms: evalResult.durationMs,
    notes: evalResult.notes ?? "",
    created_at: (evalResult.createdAt ?? new Date().toISOString())
      .replace("T", " ")
      .slice(0, 19),
  };

  try {
    const client = await getClient();
    if (!client) {
      appendJsonl(EVALS_FILE, row);
      return;
    }
    await client.insert({
      table: "eval_results",
      values: [row],
      format: "JSONEachRow",
    });
  } catch (err) {
    console.error("[ClickHouse] logEvalResult failed, using local fallback:", err);
    appendJsonl(EVALS_FILE, row);
  }
}

/** Run-ID prefix of every pipeline run of a report (see src/lib/server/generate.ts). */
export const reportRunPrefix = (reportId: string) => `run_${reportId.slice(0, 8)}_`;

/**
 * Deletes the telemetry rows of one report (called when the report is deleted), so analytics never
 * count runs whose report no longer exists.
 */
export async function deleteReportRuns(reportId: string): Promise<void> {
  const prefix = reportRunPrefix(reportId);
  const pruneLocal = () => {
    if (!fs.existsSync(RUNS_FILE)) return;
    const kept = readJsonl<{ run_id?: string }>(RUNS_FILE).filter((r) => !String(r.run_id ?? "").startsWith(prefix));
    fs.writeFileSync(RUNS_FILE, kept.map((r) => JSON.stringify(r) + "\n").join(""), "utf8");
  };
  try {
    pruneLocal(); // runs may also have landed in the local mirror while ClickHouse was down
    const client = await getClient();
    if (!client) return;
    await client.command({
      query: "ALTER TABLE copilot_runs DELETE WHERE startsWith(run_id, {prefix:String})",
      query_params: { prefix },
    });
  } catch (err) {
    console.error("[ClickHouse] deleteReportRuns failed:", err);
  }
}

/**
 * Returns aggregated KPIs for the analytics dashboard (Tab 2).
 * Falls back to local JSONL data if ClickHouse is unreachable.
 * With `runIdPrefixes`, only runs of those reports are counted (runs of deleted reports are left out).
 */
export async function getAnalyticsKPIs(opts: { runIdPrefixes?: string[] } = {}): Promise<AnalyticsKPIs> {
  const prefixes = opts.runIdPrefixes;
  try {
    const client = await getClient();
    if (!client) return buildLocalKPIs(prefixes);

    const scope = prefixes ? "arrayExists(p -> startsWith(run_id, p), {prefixes:Array(String)})" : "1";
    const query_params = prefixes ? { prefixes } : undefined;

    const [runsResult, evalsResult, flagResult, recentResult] =
      await Promise.all([
        client.query({
          query: `
            SELECT
              count()           AS total_runs,
              avg(filled_count)  AS avg_filled,
              avg(missing_count) AS avg_missing,
              avg(conflict_count) AS avg_conflict,
              avg(duration_ms)   AS avg_duration
            FROM copilot_runs
            WHERE ${scope}
          `,
          query_params,
          format: "JSONEachRow",
        }),
        client.query({
          query: `
            SELECT
              avg(score_accuracy)    AS avg_accuracy,
              avg(score_completeness) AS avg_completeness
            FROM eval_results
          `,
          format: "JSONEachRow",
        }),
        client.query({
          query: `
            SELECT category_part AS category, count() AS count
            FROM (
              SELECT arrayJoin(splitByChar(',', flag_categories)) AS category_part
              FROM copilot_runs
              WHERE flag_categories != '' AND ${scope}
            )
            GROUP BY category_part
            ORDER BY count DESC
            LIMIT 5
          `,
          query_params,
          format: "JSONEachRow",
        }),
        client.query({
          query: `
            SELECT
              run_id,
              filled_count,
              missing_count,
              conflict_count,
              duration_ms,
              toString(created_at) AS created_at
            FROM copilot_runs
            WHERE ${scope}
            ORDER BY created_at DESC
            LIMIT 10
          `,
          query_params,
          format: "JSONEachRow",
        }),
      ]);

    type RunsRow = {
      total_runs: string;
      avg_filled: string;
      avg_missing: string;
      avg_conflict: string;
      avg_duration: string;
    };
    type EvalsRow = {
      avg_accuracy: string;
      avg_completeness: string;
    };
    type FlagRow = { category: string; count: string };
    type RecentRow = {
      run_id: string;
      filled_count: string;
      missing_count: string;
      conflict_count: string;
      duration_ms: string;
      created_at: string;
    };

    const runsRows = await runsResult.json<RunsRow>();
    const evalsRows = await evalsResult.json<EvalsRow>();
    const flagRows = await flagResult.json<FlagRow>();
    const recentRows = await recentResult.json<RecentRow>();

    const r = runsRows[0] ?? {
      total_runs: "0",
      avg_filled: "0",
      avg_missing: "0",
      avg_conflict: "0",
      avg_duration: "0",
    };
    const e = evalsRows[0] ?? { avg_accuracy: "0", avg_completeness: "0" };

    return {
      totalRuns: Number(r.total_runs),
      avgFilledCount: parseFloat(r.avg_filled),
      avgMissingCount: parseFloat(r.avg_missing),
      avgConflictCount: parseFloat(r.avg_conflict),
      avgDurationMs: parseFloat(r.avg_duration),
      avgAccuracy: parseFloat(e.avg_accuracy),
      avgCompleteness: parseFloat(e.avg_completeness),
      topFlagCategories: flagRows.map((row) => ({
        category: row.category,
        count: Number(row.count),
      })),
      recentRuns: recentRows.map((row) => ({
        runId: row.run_id,
        filledCount: Number(row.filled_count),
        missingCount: Number(row.missing_count),
        conflictCount: Number(row.conflict_count),
        durationMs: Number(row.duration_ms),
        createdAt: row.created_at,
      })),
      source: "clickhouse",
    };
  } catch (err) {
    console.error("[ClickHouse] getAnalyticsKPIs failed, using local fallback:", err);
    return buildLocalKPIs(prefixes);
  }
}

// ---------------------------------------------------------------------------
// Local fallback KPI builder
// ---------------------------------------------------------------------------

type RunRow = {
  run_id: string;
  filled_count: number;
  missing_count: number;
  conflict_count: number;
  duration_ms: number;
  flag_categories: string;
  created_at: string;
};

type EvalRow = {
  score_accuracy: number;
  score_completeness: number;
};

function buildLocalKPIs(prefixes?: string[]): AnalyticsKPIs {
  const runs = readJsonl<RunRow>(RUNS_FILE).filter((r) => !prefixes || prefixes.some((p) => String(r.run_id ?? "").startsWith(p)));
  const evals = readJsonl<EvalRow>(EVALS_FILE);

  const totalRuns = runs.length;
  const avg = (arr: number[]) =>
    arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;

  const categoryCount: Record<string, number> = {};
  for (const run of runs) {
    for (const cat of (run.flag_categories ?? "").split(",").filter(Boolean)) {
      categoryCount[cat] = (categoryCount[cat] ?? 0) + 1;
    }
  }

  return {
    totalRuns,
    avgFilledCount: avg(runs.map((r) => r.filled_count)),
    avgMissingCount: avg(runs.map((r) => r.missing_count)),
    avgConflictCount: avg(runs.map((r) => r.conflict_count)),
    avgDurationMs: avg(runs.map((r) => r.duration_ms)),
    avgAccuracy: avg(evals.map((e) => e.score_accuracy)),
    avgCompleteness: avg(evals.map((e) => e.score_completeness)),
    topFlagCategories: Object.entries(categoryCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([category, count]) => ({ category, count })),
    recentRuns: runs
      .slice(-10)
      .reverse()
      .map((r) => ({
        runId: r.run_id,
        filledCount: r.filled_count,
        missingCount: r.missing_count,
        conflictCount: r.conflict_count,
        durationMs: r.duration_ms,
        createdAt: r.created_at,
      })),
    source: "local_fallback",
  };
}
