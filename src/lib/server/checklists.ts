import fs from "node:fs/promises";
import path from "node:path";
import type { Checklist } from "@/types/checklist.types";
import type { ChecklistOption } from "@/lib/reportTypes";
import { db, newId, now } from "./db";

export const DEFAULT_CHECKLIST_ID = "default";

/** Reonic's standard checklist template shipped with the repo. */
export async function loadDefaultChecklist(): Promise<Checklist> {
  const file = path.join(process.cwd(), "public", "demo-data", "checklist.example.en.json");
  return JSON.parse(await fs.readFile(file, "utf8")) as Checklist;
}

/** The built-in default plus every checklist anyone on the team imported. */
export async function listChecklists(): Promise<ChecklistOption[]> {
  const def = await loadDefaultChecklist();
  const saved = db().prepare("SELECT id, name, checklist_json, created_at FROM checklists ORDER BY created_at DESC").all();
  return [
    { id: DEFAULT_CHECKLIST_ID, name: def.name ?? "Reonic standard checklist", builtIn: true, createdAt: null, blocks: def.blocks.length },
    ...saved.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      builtIn: false,
      createdAt: Number(r.created_at),
      blocks: (JSON.parse(String(r.checklist_json)) as Checklist).blocks.length,
    })),
  ];
}

export async function getChecklist(id: string): Promise<Checklist | null> {
  if (id === DEFAULT_CHECKLIST_ID) return loadDefaultChecklist();
  const row = db().prepare("SELECT checklist_json FROM checklists WHERE id = ?").get(id);
  return row ? (JSON.parse(String(row.checklist_json)) as Checklist) : null;
}

export function saveChecklist(name: string, checklist: Checklist, userId: string): string {
  const id = newId();
  db().prepare("INSERT INTO checklists (id, name, checklist_json, created_by, created_at) VALUES (?, ?, ?, ?, ?)").run(id, name, JSON.stringify(checklist), userId, now());
  return id;
}
