import type { CopilotRunResult, PlannerFlag } from "@/types/copilot";

const FALLBACK_REGULATIONS: Record<
  PlannerFlag["category"],
  { summary: string; sourceTitle: string; sourceUrl: string }
> = {
  meter_cabinet: {
    summary:
      "Per VDE-AR-N 4100, meter cabinets for PV and controllable loads (§ 14a EnWG) require SLS switches, surge protection (SPD), and an APZ/RfZ communication field; legacy screw-fuse or wooden boards must be replaced.",
    sourceTitle: "VDE FNN — Technical Connection Rules Low Voltage (VDE-AR-N 4100)",
    sourceUrl: "https://www.vde.com/en/fnn/topics/technical-connection-rules/vde-ar-n-4100",
  },
  asbestos: {
    summary:
      "Under German TRGS 519, drilling, cutting, or mounting roof hooks on suspected asbestos-cement (Eternit) roofing is prohibited without certified remediation/notification to occupational safety authorities.",
    sourceTitle: "BAuA — TRGS 519 Asbestos: Demolition, Reconstruction or Maintenance",
    sourceUrl: "https://www.baua.de/EN/Service/Legislative-texts/Technical-rules/TRGS/TRGS-519.html",
  },
  dimensions: {
    summary:
      "Clearances under 2.10 m room height or narrow basement doors (< 75 cm) require split/low-profile buffer tanks and verified transport tilt clearances before installation scheduling.",
    sourceTitle: "VDI 4645 — Heating Systems with Heat Pumps in Residential Buildings",
    sourceUrl: "https://www.vdi.de/richtlinien/details/vdi-4645-heizungsanlagen-mit-waermepumpen-in-ein-und-zweifamilienhaeusern",
  },
  heating: {
    summary:
      "R290 (propane) monobloc outdoor heat pumps require a minimum 1.0 m safety protection zone around openings, basement windows, light wells, and drainage shafts per manufacturer/EN 378 rules.",
    sourceTitle: "BWP — Safety & Siting Guidelines for R290 Propane Heat Pumps",
    sourceUrl: "https://www.waermepumpe.de/",
  },
  grid_rules: {
    summary:
      "Under § 14a EnWG, newly installed heat pumps (> 4.2 kW) qualify for reduced grid fees via Module 1 (flat annual discount over one meter) or Module 2 (separate meter) with EEBUS or relay control.",
    sourceTitle: "Bundesnetzagentur — § 14a EnWG Controllable Consumption Devices",
    sourceUrl: "https://www.bundesnetzagentur.de/",
  },
};

export interface Stage4Options {
  enrichWithTavily?: (flags: PlannerFlag[]) => Promise<PlannerFlag[]>;
  logToClickHouse?: (result: CopilotRunResult) => Promise<void>;
}

const HOOK_TIMEOUT_MS = 8000;

async function postJsonWithTimeout(url: string, body: unknown): Promise<Response | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), HOOK_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
      cache: "no-store",
    });
    // 404/501 = Person 3's route not merged yet → silent fallback.
    if (res.status === 404 || res.status === 501) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    return res;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Stage 4 hooks that call Person 3's integration routes over HTTP (same origin), so this module
 * has no build-time dependency on src/lib/integrations/**. Contract (see agent_logs/person2_pipeline.md):
 *  - POST /api/integrations/regulations  { flags: PlannerFlag[] } -> { flags: PlannerFlag[] }  (Tavily)
 *  - POST /api/integrations/telemetry    { runId, visitId?, stats, flags, itemStatusCounts } -> 2xx (ClickHouse)
 */
export function createHttpStage4Hooks(origin: string, visitId?: string): Stage4Options {
  const base = origin.replace(/\/+$/, "");
  return {
    enrichWithTavily: async (flags) => {
      const res = await postJsonWithTimeout(`${base}/api/integrations/regulations`, { flags });
      if (!res) return flags;
      const data = (await res.json()) as { flags?: PlannerFlag[] };
      if (!Array.isArray(data.flags) || data.flags.length !== flags.length) return flags;
      // Only accept regulationCheck enrichment; never let the hook rewrite our own findings.
      return flags.map((f, i) => {
        const rc = data.flags![i]?.regulationCheck;
        return rc && typeof rc.sourceUrl === "string" ? { ...f, regulationCheck: rc } : f;
      });
    },
    logToClickHouse: async (result) => {
      const itemStatusCounts: Record<string, number> = {};
      for (const it of Object.values(result.items)) {
        itemStatusCounts[it.status] = (itemStatusCounts[it.status] ?? 0) + 1;
      }
      await postJsonWithTimeout(`${base}/api/integrations/telemetry`, {
        runId: result.runId,
        visitId,
        stats: result.stats,
        flags: result.flags.map((f) => ({ id: f.id, level: f.level, category: f.category, title: f.title })),
        itemStatusCounts,
        unassignedPhotoCount: result.unassignedPhotos.length,
      });
    },
  };
}

/**
 * Stage 4: Enriches PlannerFlag[] with regulatory citations and logs telemetry.
 * Accepts optional Person 3 integration hooks (with safe try/catch fallbacks).
 */
export async function runStage4EnrichmentAndTelemetry(
  result: CopilotRunResult,
  hooks?: Stage4Options
): Promise<CopilotRunResult> {
  let enrichedFlags = result.flags;

  if (hooks?.enrichWithTavily && enrichedFlags.length > 0) {
    try {
      enrichedFlags = await hooks.enrichWithTavily(enrichedFlags);
    } catch (err) {
      console.warn("Stage 4 Tavily hook failed, using fallback citations:", err);
    }
  }

  // Ensure every flag has a regulatory summary even when offline or in DEMO_FALLBACK
  enrichedFlags = enrichedFlags.map((flag) => {
    if (flag.regulationCheck) return flag;
    const fallback = FALLBACK_REGULATIONS[flag.category];
    return fallback ? { ...flag, regulationCheck: fallback } : flag;
  });

  const finalResult: CopilotRunResult = {
    ...result,
    flags: enrichedFlags,
    stats: {
      ...result.stats,
      durationMs: result.stats.durationMs,
    },
  };

  if (hooks?.logToClickHouse) {
    try {
      await hooks.logToClickHouse(finalResult);
    } catch (err) {
      console.warn("Stage 4 ClickHouse telemetry hook failed:", err);
    }
  }

  return finalResult;
}
