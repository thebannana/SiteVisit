/**
 * src/lib/integrations/tavily.ts
 *
 * Tavily Regulatory Grounding — Agent 3 (Partner Integrations)
 *
 * Exports:
 *   enrichFlagsWithTavily(flags: PlannerFlag[]): Promise<PlannerFlag[]>
 *
 * Uses @tavily/core to look up authoritative German/EU installation rules
 * and populate flag.regulationCheck for each unresolved flag.
 *
 * DEMO_FALLBACK: Returns flags unchanged (with synthetic stub) when
 * TAVILY_API_KEY is absent or DEMO_FALLBACK=true.
 */

import { tavily } from "@tavily/core";
import type { PlannerFlag } from "@/types/copilot";

// ---------------------------------------------------------------------------
// Regulation query map — covers the 4 key German/EU installation rules
// ---------------------------------------------------------------------------
const REGULATION_QUERIES: Record<PlannerFlag["category"], string> = {
  asbestos:
    "TRGS 519 Asbest Abbruch Sanierung Instandhaltung Anforderungen Deutschland",
  grid_rules:
    "§ 14a EnWG steuerbare Verbrauchseinrichtungen Netzanschluss Anforderungen 2024",
  heating:
    "R290 Propan Wärmepumpe 1 Meter Schachtabstand Clearance Anforderungen EN 378",
  meter_cabinet:
    "VDE-AR-N 4100 Zählerschrank Anforderungen Messeinrichtung Deutschland",
  dimensions:
    "Photovoltaik Dachfläche Mindestmaße Anforderungen DIN VDE Installation Deutschland",
};

// Stub results used when Tavily is unavailable (DEMO_FALLBACK)
const DEMO_STUBS: Record<
  PlannerFlag["category"],
  { summary: string; sourceTitle: string; sourceUrl: string }
> = {
  asbestos: {
    summary:
      "TRGS 519 regelt den sicheren Umgang mit Asbest bei Abbruch-, Sanierungs- und Instandhaltungsarbeiten. Vor Beginn ist eine Gefährdungsbeurteilung und ggf. Anzeigepflicht beim Gewerbeaufsichtsamt erforderlich.",
    sourceTitle: "TRGS 519 – BAuA (Demo)",
    sourceUrl: "https://www.baua.de/DE/Angebote/Regelwerk/TRGS/TRGS-519.html",
  },
  grid_rules: {
    summary:
      "§ 14a EnWG verpflichtet Netzbetreiber, steuerbare Verbrauchseinrichtungen (u.a. Wärmepumpen, Wallboxen, Batteriespeicher) ab 2024 netzorientiert zu steuern. Reduziertes Netzentgelt als Ausgleich.",
    sourceTitle: "§ 14a EnWG – Bundesnetzagentur (Demo)",
    sourceUrl:
      "https://www.bundesnetzagentur.de/DE/Fachthemen/ElektrizitaetundGas/NetzzugangUndMesswesen/14a/start.html",
  },
  heating: {
    summary:
      "EN 378 und nationale Umsetzung: R290 (Propan) Wärmepumpen mit einer Füllmenge > 150 g müssen mindestens 1 m Mindestabstand zu Öffnungen einhalten. Schacht-Clearance und Lüftungsanforderungen sind standortspezifisch zu prüfen.",
    sourceTitle: "EN 378 R290 Clearance – BDH (Demo)",
    sourceUrl:
      "https://www.bdh-koeln.de/presse/pressemitteilungen/detail/r290-waermepumpen-anforderungen.html",
  },
  meter_cabinet: {
    summary:
      "VDE-AR-N 4100 definiert die technischen Anforderungen an Zählerschränke für moderne Messeinrichtungen. Mindestens 250mm Einbautiefe, IP 44, und Platz für kommunikationstechnische Einrichtungen sind vorgeschrieben.",
    sourceTitle: "VDE-AR-N 4100 Zählerschrank (Demo)",
    sourceUrl:
      "https://www.vde.com/de/fnn/themen/tar/tar-niederspannung/vde-ar-n-4100",
  },
  dimensions: {
    summary:
      "Für netzgekoppelte PV-Anlagen in Deutschland gilt DIN VDE 0100-712. Abstände zum Firsts und zu Dachrändern sind gemäß Hersteller- und Netzbetreibervorgaben einzuhalten.",
    sourceTitle: "DIN VDE 0100-712 PV-Anlagen (Demo)",
    sourceUrl: "https://www.vde.com/de/vde-verlag/normen/0100-712",
  },
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isDemoMode(): boolean {
  return (
    process.env.DEMO_FALLBACK === "true" ||
    !process.env.TAVILY_API_KEY ||
    process.env.TAVILY_API_KEY.trim() === ""
  );
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/**
 * Enriches each PlannerFlag with a regulationCheck by querying Tavily for
 * the most relevant German/EU regulatory source for the flag's category.
 *
 * Flags that already have regulationCheck populated are skipped.
 * On DEMO_FALLBACK mode, synthetic stubs are used instead of live API calls.
 *
 * @param flags - Array of PlannerFlag from the pipeline output
 * @returns The same array with regulationCheck populated on each flag
 */
export async function enrichFlagsWithTavily(
  flags: PlannerFlag[]
): Promise<PlannerFlag[]> {
  if (flags.length === 0) return flags;

  // --- DEMO_FALLBACK ---
  if (isDemoMode()) {
    return flags.map((flag) => ({
      ...flag,
      regulationCheck: flag.regulationCheck ?? DEMO_STUBS[flag.category],
    }));
  }

  // --- Live Tavily API ---
  const client = tavily({ apiKey: process.env.TAVILY_API_KEY! });

  // Process flags concurrently, but skip those already enriched
  const enriched = await Promise.all(
    flags.map(async (flag): Promise<PlannerFlag> => {
      if (flag.regulationCheck) return flag; // already enriched

      const query = REGULATION_QUERIES[flag.category];
      try {
        const result = await client.search(query, {
          searchDepth: "advanced",
          maxResults: 3,
          // Prefer authoritative German regulatory sources
          includeDomains: [
            "baua.de",
            "vde.com",
            "bundesnetzagentur.de",
            "gesetze-im-internet.de",
            "bdh-koeln.de",
            "zveh.de",
            "dena.de",
          ],
        });

        const topResult = result.results?.[0];
        if (!topResult) {
          // Fall back to demo stub if Tavily returned nothing
          return { ...flag, regulationCheck: DEMO_STUBS[flag.category] };
        }

        return {
          ...flag,
          regulationCheck: {
            summary:
              topResult.content?.slice(0, 400) ??
              DEMO_STUBS[flag.category].summary,
            sourceTitle: topResult.title ?? DEMO_STUBS[flag.category].sourceTitle,
            sourceUrl: topResult.url ?? DEMO_STUBS[flag.category].sourceUrl,
          },
        };
      } catch (err) {
        console.error(
          `[Tavily] Failed to enrich flag ${flag.id} (${flag.category}):`,
          err
        );
        // Graceful degradation: use demo stub on any network/API error
        return { ...flag, regulationCheck: DEMO_STUBS[flag.category] };
      }
    })
  );

  return enriched;
}
