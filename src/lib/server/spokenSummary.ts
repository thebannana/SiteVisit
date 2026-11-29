/**
 * Short spoken summary of a report, written to be read aloud: plain sentences, no symbols,
 * at most a few item names per list. Built only from the stored report, never from client text.
 */
import type { ChecklistItem } from "@/types/checklist.types";
import type { ReportDetail } from "@/lib/reportTypes";
import type { Locale } from "@/i18n/dictionary";
import { FILLABLE_TYPES, allItems, computeVisibility } from "@/components/checklistLogic";

const MAX_NAMES = 3;
const LEVEL_RANK = { high: 0, medium: 1, low: 2 } as const;

/** Item titles are written for screens; strip markdown and trailing punctuation for speech. */
const speakable = (s: string) =>
  s
    .replace(/<[^>]*>/g, "")
    .replace(/[*_#`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.:;,?!]+$/, "");

function list(names: string[], and: string) {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} ${and} ${names[names.length - 1]}`;
}

const TEXT = {
  en: {
    and: "and",
    notGenerated: (title: string) => `${title}. The checklist has not been generated yet.`,
    complete: (done: number, total: number) => `${done} of ${total} fields are complete.`,
    allComplete: (total: number) => `All ${total} fields are complete.`,
    conflicts: (n: number, names: string) => (n === 1 ? `One conflict: ${names}.` : `${n} conflicts, including ${names}.`),
    missing: (n: number, names: string) => (n === 1 ? `One field is missing: ${names}.` : `${n} fields are missing, including ${names}.`),
    risk: (level: string, title: string) => `Top risk, ${level}: ${title}.`,
    level: { high: "high", medium: "medium", low: "low" },
    noRisk: "No red flags.",
    signed: (done: number, total: number) => (done === total ? "All signatures are done." : `${done} of ${total} signatures are done.`),
    closed: "The report is signed and closed.",
  },
  de: {
    and: "und",
    notGenerated: (title: string) => `${title}. Die Checkliste wurde noch nicht erstellt.`,
    complete: (done: number, total: number) => `${done} von ${total} Feldern sind ausgefüllt.`,
    allComplete: (total: number) => `Alle ${total} Felder sind ausgefüllt.`,
    conflicts: (n: number, names: string) => (n === 1 ? `Ein Widerspruch: ${names}.` : `${n} Widersprüche, unter anderem ${names}.`),
    missing: (n: number, names: string) => (n === 1 ? `Ein Feld fehlt: ${names}.` : `${n} Felder fehlen, unter anderem ${names}.`),
    risk: (level: string, title: string) => `Größtes Risiko, ${level}: ${title}.`,
    level: { high: "hoch", medium: "mittel", low: "niedrig" },
    noRisk: "Keine Warnungen.",
    signed: (done: number, total: number) => (done === total ? "Alle Unterschriften liegen vor." : `${done} von ${total} Unterschriften liegen vor.`),
    closed: "Der Bericht ist unterschrieben und abgeschlossen.",
  },
} satisfies Record<Locale, unknown>;

export function buildSpokenSummary(report: ReportDetail, locale: Locale): string {
  const T = TEXT[locale];
  const title = speakable(report.title);
  if (!report.result) return T.notGenerated(title);

  const { checklist, items } = report;
  const visibility = computeVisibility(checklist, items);
  const fillable = allItems(checklist).filter((i) => FILLABLE_TYPES.has(i.type) && visibility.items.has(i.id));
  const statusOf = (i: ChecklistItem) => items[i.id]?.status ?? "missing";
  const name = (i: ChecklistItem) => speakable(i.title);
  const isRequired = (i: ChecklistItem) =>
    ("required" in i && i.required) || ("parts" in i && i.parts.some((p) => "required" in p && p.required));

  const conflicts = fillable.filter((i) => statusOf(i) === "conflict");
  // Required fields first: they block the planner.
  const missing = fillable.filter((i) => statusOf(i) === "missing").sort((a, b) => Number(isRequired(b)) - Number(isRequired(a)));
  const done = fillable.length - conflicts.length - missing.length;

  const parts: string[] = [`${title}.`];
  parts.push(done === fillable.length ? T.allComplete(fillable.length) : T.complete(done, fillable.length));
  if (conflicts.length) parts.push(T.conflicts(conflicts.length, list(conflicts.slice(0, MAX_NAMES).map(name), T.and)));
  if (missing.length) parts.push(T.missing(missing.length, list(missing.slice(0, MAX_NAMES).map(name), T.and)));

  const top = [...report.result.flags].sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level])[0];
  parts.push(top ? T.risk(T.level[top.level], speakable(top.title)) : T.noRisk);

  if (report.status === "closed") parts.push(T.closed);
  else if (report.signaturesRequired > 0) parts.push(T.signed(report.signaturesDone, report.signaturesRequired));

  return parts.join(" ");
}
