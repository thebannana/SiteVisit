/**
 * CLI for the synthetic eval suite. Requires the dev server (`npm run dev`).
 *
 *   node src/eval/runEval.mjs                      # all visits, cached Stage 1 (photo_catalog.json)
 *   node src/eval/runEval.mjs --visit visit-3      # one visit
 *   node src/eval/runEval.mjs --live               # re-run Gemini Vision on every photo
 *   node src/eval/runEval.mjs --deterministic      # TypeScript logic checks only, no Gemini
 *   EVAL_BASE_URL=http://localhost:3001 node src/eval/runEval.mjs
 *
 * The eval route is admin-only: sign in as an admin in the browser, copy the value of the
 * `sv_session` cookie (DevTools → Application → Cookies) and pass it as EVAL_SESSION=<value>.
 *
 * Writes src/eval/results/eval-report.json (or eval-report.<visit>.json).
 */
import fs from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import path from "node:path";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const base = process.env.EVAL_BASE_URL || "http://localhost:3000";
const visit = opt("--visit", "all");
const params = new URLSearchParams({
  visit,
  stage1: flag("--live") ? "live" : "catalog",
  mode: flag("--deterministic") ? "deterministic" : "full",
  includeResults: flag("--results") ? "1" : "0",
});

const pct = (n) => (n === null || n === undefined ? "  n/a" : `${(n * 100).toFixed(1).padStart(5)}%`);

console.log(`GET ${base}/api/pipeline/eval?${params} ...`);
const t0 = Date.now();
// node:http instead of fetch: undici's 300 s header timeout is shorter than a full 3-visit run.
const { res, raw } = await new Promise((resolve, reject) => {
  const url = new URL(`${base}/api/pipeline/eval?${params}`);
  const lib = url.protocol === "https:" ? https : http;
  const session = process.env.EVAL_SESSION?.trim();
  const headers = session ? { cookie: `sv_session=${session}` } : {};
  const req = lib.get(url, { timeout: 0, headers }, (r) => {
    let data = "";
    r.setEncoding("utf8");
    r.on("data", (c) => (data += c));
    r.on("end", () => resolve({ res: { status: r.statusCode ?? 0, ok: (r.statusCode ?? 0) < 400 }, raw: data }));
  });
  req.on("error", reject);
});
let body;
try {
  body = JSON.parse(raw);
} catch {
  console.error(`HTTP ${res.status}: non-JSON response (is the dev server healthy? On Node < 22.12 start it with NODE_OPTIONS=--experimental-require-module).`);
  console.error(raw.slice(0, 400));
  process.exit(1);
}
if (res.status === 401 || res.status === 403) {
  console.error(`HTTP ${res.status}: the eval route is admin-only. Sign in as an admin and pass the sv_session cookie value as EVAL_SESSION (see the header of this file).`);
  process.exit(1);
}
if (!res.ok) {
  console.error(`HTTP ${res.status}:`, body);
  process.exit(1);
}

const outDir = path.resolve("src/eval/results");
await fs.mkdir(outDir, { recursive: true });
const outFile = path.join(outDir, visit === "all" ? "eval-report.json" : `eval-report.${visit}.json`);
await fs.writeFile(outFile, JSON.stringify(body, null, 2));

console.log(`\nDeterministic checks: ${body.deterministic.filter((c) => c.passed).length}/${body.deterministic.length} passed`);
for (const c of body.deterministic) if (!c.passed) console.log(`  ✗ ${c.name}: ${c.detail}`);

if (body.visits) {
  console.log(`\nModel ${body.model} · Stage 1 ${body.stage1Mode} · ${((Date.now() - t0) / 1000).toFixed(1)}s\n`);
  console.log("visit     precision  recall  halluc.  conflicts  flags   roles   traps   OVERALL");
  for (const v of body.visits) {
    if (v.error) {
      console.log(`${v.visitId}  ERROR ${v.error}`);
      continue;
    }
    const s = v.score;
    console.log(
      `${s.visitId}   ${pct(s.precision)}  ${pct(s.recall)}  ${pct(s.hallucinationRate)}  ${pct(s.conflictRecall)}    ${pct(s.flagRecall)} ${pct(s.speakerRoleAccuracy)} ${pct(s.trapPassRate)}  ${pct(s.overall)}`
    );
  }
  const m = body.summary;
  console.log(
    `MEAN      ${pct(m.precision)}  ${pct(m.recall)}  ${pct(m.hallucinationRate)}             ${pct(m.flagRecall)} ${pct(m.speakerRoleAccuracy)} ${pct(m.trapPassRate)}  ${pct(m.overall)}`
  );
  console.log("\nField accuracy:", body.analytics.fieldAccuracy.map((f) => `${f.category} ${pct(f.accuracy)} (n=${f.samples})`).join(" · "));

  for (const v of body.visits) {
    if (!v.score) continue;
    const wrong = v.score.units.filter((u) => !u.correct);
    const failedTraps = v.score.traps.filter((t) => !t.passed);
    if (!wrong.length && !failedTraps.length && !v.score.errors.length) continue;
    console.log(`\n--- ${v.visitId}: ${wrong.length} wrong unit(s)`);
    for (const u of wrong) console.log(`  ✗ ${u.key}\n      expected ${u.expected}\n      got      ${u.got}`);
    for (const t of failedTraps) console.log(`  ✗ TRAP ${t.name}: ${t.detail}`);
    for (const e of v.score.errors) console.log(`  ! ${e}`);
    if (v.score.conflicts.missed.length) console.log(`  missed conflicts: ${v.score.conflicts.missed.join("; ")}`);
    if (v.score.flags.missed.length) console.log(`  missed flags: ${v.score.flags.missed.join(", ")}`);
  }
}
console.log(`\nSaved ${path.relative(process.cwd(), outFile)}`);
