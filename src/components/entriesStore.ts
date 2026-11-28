"use client";

import type { Checklist } from "@/types/checklist.types";
import type { CopilotRunResult } from "@/types/copilot";
import type { ItemsState } from "./checklistLogic";
import type { SignatureRecord } from "./ChecklistRenderer";
import { DEMO_CHECKLIST, PRESET_VISITS, mockResultForVisit } from "./mockData";

export type EntryType = "image" | "audio" | "transcript" | "notes";
export type EntryStatus = "draft" | "processing" | "completed" | "failed";

export interface Entry {
  id: string;
  title: string;
  type: EntryType;
  status: EntryStatus;
  createdAt: string;
  updatedAt: string;
  tags: string[];
  language: "de" | "en";
  autoDetectLanguage: boolean;
  identifySpeakers: boolean;
  notes: string;
  owner: string;
  excerpt: string;
  progress: number; // 0-100
  visitId: string | null;
  checklist: Checklist;
  runResult: CopilotRunResult | null;
  itemsState: ItemsState;
  signatures: Record<string, SignatureRecord>;
  lockedSegments: string[];
}

const STORAGE_KEY = "reonic_copilot_entries_v1";

function buildSeedEntries(): Entry[] {
  const now = Date.now();
  const v1 = PRESET_VISITS[0];
  const v2 = PRESET_VISITS[1] ?? PRESET_VISITS[0];
  const r1 = mockResultForVisit(v1.id);
  const r2 = mockResultForVisit(v2.id);

  return [
    {
      id: `entry-${v1.id}`,
      title: `${v1.label} · ${v1.customer}`,
      type: "image",
      status: "completed",
      createdAt: new Date(now - 1000 * 60 * 60 * 5).toISOString(),
      updatedAt: new Date(now - 1000 * 60 * 42).toISOString(),
      tags: ["PV", "Zählerschrank", "TRGS 519"],
      language: "de",
      autoDetectLanguage: true,
      identifySpeakers: true,
      notes: v1.subtitle,
      owner: "Consultant",
      excerpt: v1.subtitle,
      progress: 100,
      visitId: v1.id,
      checklist: r1.checklistTemplate,
      runResult: r1,
      itemsState: r1.items,
      signatures: {},
      lockedSegments: [],
    },
    {
      id: `entry-${v2.id}-draft`,
      title: `${v2.label} · ${v2.customer}`,
      type: "transcript",
      status: "draft",
      createdAt: new Date(now - 1000 * 60 * 60 * 26).toISOString(),
      updatedAt: new Date(now - 1000 * 60 * 60 * 3).toISOString(),
      tags: ["Heat Pump", "R290"],
      language: "de",
      autoDetectLanguage: true,
      identifySpeakers: true,
      notes: v2.subtitle,
      owner: "Consultant",
      excerpt: v2.subtitle,
      progress: 64,
      visitId: v2.id,
      checklist: DEMO_CHECKLIST,
      runResult: r2,
      itemsState: r2.items,
      signatures: {},
      lockedSegments: [],
    },
  ];
}

// TODO: Replace localStorage persistence with real /api/entries CRUD endpoints.
export function loadEntries(): Entry[] {
  if (typeof window === "undefined") return buildSeedEntries();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = buildSeedEntries();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Entry[]) : buildSeedEntries();
  } catch {
    return buildSeedEntries();
  }
}

export function saveEntries(entries: Entry[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore quota errors
  }
}

export function upsertEntry(entry: Entry): Entry[] {
  const existing = loadEntries();
  const idx = existing.findIndex((e) => e.id === entry.id);
  const next =
    idx >= 0
      ? existing.map((e, i) => (i === idx ? { ...entry, updatedAt: new Date().toISOString() } : e))
      : [{ ...entry, updatedAt: new Date().toISOString() }, ...existing];
  saveEntries(next);
  return next;
}

export function deleteEntryById(id: string): Entry[] {
  const next = loadEntries().filter((e) => e.id !== id);
  saveEntries(next);
  return next;
}

export function resetEntries(): Entry[] {
  const seed = buildSeedEntries();
  saveEntries(seed);
  return seed;
}
