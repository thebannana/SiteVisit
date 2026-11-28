#!/usr/bin/env node
// Runs the Next.js CLI with the Node flags this app needs on older Node 22 releases:
//  --experimental-require-module  Tailwind v4 require()s the ESM-only `magic-string` (unflagged in Node 22.12)
//  --experimental-sqlite          src/lib/server uses `node:sqlite` (unflagged in Node 22.13)
// On newer Node versions no flags are added. Usage: node scripts/next.mjs <next args...>
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const [major, minor] = process.versions.node.split(".").map(Number);
const older = (maj, min) => major < maj || (major === maj && minor < min);

const flags = [];
if (older(22, 12)) flags.push("--experimental-require-module");
if (older(22, 13)) flags.push("--experimental-sqlite");

const env = { ...process.env };
const current = env.NODE_OPTIONS ?? "";
const missing = flags.filter((f) => !current.includes(f));
if (missing.length) env.NODE_OPTIONS = `${current} ${missing.join(" ")}`.trim();

const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, ...process.argv.slice(2)], { stdio: "inherit", env });
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
