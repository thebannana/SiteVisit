/**
 * Reports: a site visit's inputs (checklist, transcript, voice notes, photos), the copilot result,
 * the user's edits and signatures. A report stays a draft until every visible Signature item is
 * signed (SMS-code verified); then it is closed and read-only.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { Checklist, ChecklistItem } from "@/types/checklist.types";
import type { CopilotRunResult, FilledItemResult } from "@/types/copilot";
import type {
  ItemChange,
  ReportDetail,
  ReportEvent,
  ReportEventType,
  ReportStatus,
  ReportSummary,
  SignatureEntry,
  StatusCounts,
  StoredPhoto,
  Transcript,
  VoiceNote,
} from "@/lib/reportTypes";
import { FILLABLE_TYPES, allItems, computeVisibility, lockedSegmentKeys, segmentOfItems, signatureItems } from "@/components/checklistLogic";
import type { AppUser } from "./session";
import { UPLOADS_DIR, db, newId, now, parseJson } from "./db";

export const MAX_PHOTOS = 80;
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const IMAGE_EXT = /\.(jpe?g|png|webp|heic|heif)$/i;
const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".heic": "image/heic",
  ".heif": "image/heif",
};

type Row = Record<string, unknown>;

// ---------------------------------------------------------------------------------------------
// Reading

export function getReportRow(id: string): Row | undefined {
  return db()
    .prepare("SELECT r.*, u.first_name AS owner_first, u.last_name AS owner_last FROM reports r JOIN users u ON u.id = r.owner_id WHERE r.id = ?")
    .get(id);
}

/** Owners see their own reports; admins see all. */
export const canAccess = (user: AppUser, row: Row) => user.role === "admin" || String(row.owner_id) === user.id;

/** The report if this user may open it, else undefined (callers answer 404 so ids don't leak). */
export function accessibleReport(user: AppUser, id: string): Row | undefined {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  const row = getReportRow(id);
  return row && canAccess(user, row) ? row : undefined;
}

function countStatuses(checklist: Checklist, items: Record<string, FilledItemResult>): StatusCounts {
  const visibility = computeVisibility(checklist, items);
  const counts: StatusCounts = { filled: 0, verified: 0, conflict: 0, missing: 0, total: 0 };
  for (const i of allItems(checklist)) {
    if (!FILLABLE_TYPES.has(i.type) || !visibility.items.has(i.id)) continue;
    counts.total++;
    counts[items[i.id]?.status ?? "missing"]++;
  }
  return counts;
}

/** Visible Signature items (hidden ones don't need signing). */
function requiredSignatures(checklist: Checklist, items: Record<string, FilledItemResult>) {
  const visibility = computeVisibility(checklist, items);
  return signatureItems(checklist).filter((s) => visibility.items.has(s.item.id));
}

function toSummary(row: Row): ReportSummary {
  const checklist = parseJson<Checklist>(row.checklist_json, { type: "unknown", blocks: [] } as unknown as Checklist);
  const items = parseJson<Record<string, FilledItemResult>>(row.items_json, {});
  const signatures = parseJson<Record<string, SignatureEntry>>(row.signatures_json, {});
  const required = requiredSignatures(checklist, items);
  return {
    id: String(row.id),
    title: String(row.title),
    status: row.status as ReportStatus,
    ownerName: `${String(row.owner_first ?? "")} ${String(row.owner_last ?? "")}`.trim(),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    closedAt: row.closed_at ? Number(row.closed_at) : null,
    hasResult: !!row.result_json,
    runError: row.run_error ? String(row.run_error) : null,
    counts: countStatuses(checklist, items),
    signaturesDone: required.filter((s) => signatures[s.item.id]).length,
    signaturesRequired: required.length,
  };
}

export function toDetail(row: Row): ReportDetail {
  return {
    ...toSummary(row),
    ownerId: String(row.owner_id),
    checklist: parseJson<Checklist>(row.checklist_json, { type: "unknown", blocks: [] } as unknown as Checklist),
    transcript: parseJson<Transcript | null>(row.transcript_json, null),
    voiceNotes: parseJson<VoiceNote[]>(row.voice_notes_json, []),
    photos: parseJson<StoredPhoto[]>(row.photos_json, []),
    result: parseJson<CopilotRunResult | null>(row.result_json, null),
    items: parseJson<Record<string, FilledItemResult>>(row.items_json, {}),
    signatures: parseJson<Record<string, SignatureEntry>>(row.signatures_json, {}),
    events: listReportEvents(String(row.id)),
  };
}

export function listReports(user: AppUser): ReportSummary[] {
  const base = "SELECT r.*, u.first_name AS owner_first, u.last_name AS owner_last FROM reports r JOIN users u ON u.id = r.owner_id";
  const rows =
    user.role === "admin"
      ? db().prepare(`${base} ORDER BY r.updated_at DESC`).all()
      : db().prepare(`${base} WHERE r.owner_id = ? ORDER BY r.updated_at DESC`).all(user.id);
  return rows.map(toSummary);
}

// ---------------------------------------------------------------------------------------------
// Creating

export const isJunkFile = (name: string) => name.includes("__MACOSX/") || path.basename(name).startsWith("._");
export const isImageFile = (f: File) => IMAGE_EXT.test(f.name) && (!f.type || f.type.startsWith("image/"));

const safeName = (name: string) =>
  path
    .basename(name)
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^\.+/, "")
    .slice(-80) || "photo.jpg";

/** Adds photos to an existing draft (e.g. dropped straight into a photo slot while reviewing). */
export async function addReportPhotos(row: Row, files: File[]): Promise<StoredPhoto[]> {
  const id = String(row.id);
  const existing = parseJson<StoredPhoto[]>(row.photos_json, []);
  if (existing.length + files.length > MAX_PHOTOS) throw new Error(`At most ${MAX_PHOTOS} photos per report.`);
  const dir = path.join(UPLOADS_DIR, id);
  await fs.mkdir(dir, { recursive: true });
  const added: StoredPhoto[] = [];
  for (const [i, file] of files.entries()) {
    const name = `${String(existing.length + i + 1).padStart(3, "0")}-${safeName(file.name)}`;
    await fs.writeFile(path.join(dir, name), Buffer.from(await file.arrayBuffer()));
    added.push({ fileName: file.name, url: `/api/reports/${id}/photos/${encodeURIComponent(name)}`, size: file.size });
  }
  db().prepare("UPDATE reports SET photos_json = ?, updated_at = ? WHERE id = ?").run(JSON.stringify([...existing, ...added]), now(), id);
  return added;
}

export async function createReport(
  owner: AppUser,
  input: { title: string; checklist: Checklist; transcript: Transcript | null; voiceNotes: VoiceNote[]; photos: File[] },
): Promise<string> {
  const id = newId();
  const dir = path.join(UPLOADS_DIR, id);
  await fs.mkdir(dir, { recursive: true });
  const stored: StoredPhoto[] = [];
  try {
    for (const [i, file] of input.photos.entries()) {
      const name = `${String(i + 1).padStart(3, "0")}-${safeName(file.name)}`;
      await fs.writeFile(path.join(dir, name), Buffer.from(await file.arrayBuffer()));
      stored.push({ fileName: file.name, url: `/api/reports/${id}/photos/${encodeURIComponent(name)}`, size: file.size });
    }
    const t = now();
    db()
      .prepare(
        `INSERT INTO reports (id, owner_id, title, status, checklist_json, transcript_json, voice_notes_json, photos_json, created_at, updated_at)
         VALUES (?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        owner.id,
        input.title,
        JSON.stringify(input.checklist),
        input.transcript ? JSON.stringify(input.transcript) : null,
        JSON.stringify(input.voiceNotes),
        JSON.stringify(stored),
        t,
        t,
      );
  } catch (err) {
    await fs.rm(dir, { recursive: true, force: true });
    throw err;
  }
  return id;
}

/** Resolves a stored photo file name to its path; null if it isn't one of this report's photos. */
export function photoPath(reportId: string, fileName: string): { file: string; mime: string } | null {
  if (!/^[\w.-]+$/.test(fileName) || fileName.startsWith(".")) return null;
  const file = path.join(UPLOADS_DIR, reportId, fileName);
  if (path.dirname(file) !== path.join(UPLOADS_DIR, reportId)) return null;
  return { file, mime: MIME_BY_EXT[path.extname(fileName).toLowerCase()] ?? "application/octet-stream" };
}

// ---------------------------------------------------------------------------------------------
// Editing

const emptyResult = (itemId: string): FilledItemResult => ({ itemId, status: "missing", confidence: 0, evidence: [] });

/** Validates one change against the item definition. Returns the new value or an error message. */
function applyChange(item: ChecklistItem, current: FilledItemResult, change: ItemChange, photoUrls: Set<string>): FilledItemResult | string {
  if (item.type === "Image") {
    if (!change.imageParts) return `“${item.title}” expects photos.`;
    const partIds = new Set(item.parts.map((p) => p.id));
    const imageParts: Record<string, string[]> = { ...current.imageParts };
    for (const [partId, urls] of Object.entries(change.imageParts)) {
      const part = item.parts.find((p) => p.id === partId);
      if (!part || !partIds.has(partId)) return `Unknown photo slot in “${item.title}”.`;
      if (!Array.isArray(urls) || urls.some((u) => typeof u !== "string" || !photoUrls.has(u))) return "Only this report’s photos can be attached.";
      const unique = [...new Set(urls)];
      if (part.maxAttachments > 0 && unique.length > part.maxAttachments) return `“${part.title}” allows at most ${part.maxAttachments} photo(s).`;
      imageParts[partId] = unique;
    }
    const any = Object.values(imageParts).some((l) => l.length > 0);
    return { ...current, imageParts, status: any ? "verified" : "missing", confidence: any ? 1 : 0, conflictNote: undefined };
  }

  const value = change.value ?? undefined;
  if (item.type === "Radio") {
    if (value !== undefined && (typeof value !== "string" || !item.parts.some((p) => p.id === value))) return `Invalid choice for “${item.title}”.`;
  } else if (item.type === "Checkbox") {
    if (value !== undefined && (!Array.isArray(value) || value.some((v) => !item.parts.some((p) => p.id === v)))) return `Invalid choice for “${item.title}”.`;
  } else if (item.type === "Freetext") {
    if (value !== undefined && (typeof value !== "string" || value.length > 5000)) return `“${item.title}” must be text (max 5000 characters).`;
  } else {
    return "This item can’t be edited.";
  }
  const empty = value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
  return {
    ...current,
    value: empty ? undefined : Array.isArray(value) ? [...new Set(value)] : value,
    status: empty ? "missing" : "verified",
    confidence: empty ? 0 : 1,
    conflictNote: empty ? current.conflictNote : undefined,
  };
}

export function updateItems(row: Row, changes: Record<string, ItemChange>): { items: Record<string, FilledItemResult> } | { error: string; status: number } {
  if (row.status !== "draft") return { error: "This report is closed and can’t be edited.", status: 409 };
  const detail = toDetail(row);
  const byId = new Map(allItems(detail.checklist).map((i) => [i.id, i]));
  const segOf = segmentOfItems(detail.checklist);
  const locked = lockedSegmentKeys(detail.checklist, Object.keys(detail.signatures));
  const photoUrls = new Set(detail.photos.map((p) => p.url));
  const items = { ...detail.items };

  for (const [itemId, change] of Object.entries(changes)) {
    const item = byId.get(itemId);
    if (!item || !FILLABLE_TYPES.has(item.type)) return { error: "Unknown checklist item.", status: 400 };
    if (locked.has(segOf.get(itemId) ?? "")) return { error: `“${"title" in item ? item.title : itemId}” is in a signed section and is locked.`, status: 409 };
    const next = applyChange(item, items[itemId] ?? emptyResult(itemId), change, photoUrls);
    if (typeof next === "string") return { error: next, status: 400 };
    items[itemId] = next;
  }

  db().prepare("UPDATE reports SET items_json = ?, updated_at = ? WHERE id = ? AND status = 'draft'").run(JSON.stringify(items), now(), String(row.id));
  return { items };
}

// ---------------------------------------------------------------------------------------------
// Signing

/** Which unsigned, visible Signature items can be signed, and whose phone gets the code. */
export function signTargets(row: Row, itemIds: string[]) {
  const detail = toDetail(row);
  const required = requiredSignatures(detail.checklist, detail.items);
  const byId = new Map(required.map((s) => [s.item.id, s]));
  const targets = [];
  for (const id of new Set(itemIds)) {
    const s = byId.get(id);
    if (!s) return { error: "That signature isn’t part of this report or is hidden." };
    if (detail.signatures[id]) return { error: `“${s.item.title}” is already signed.` };
    targets.push(s);
  }
  if (targets.length === 0) return { error: "Nothing to sign." };
  const userSigned = targets.every((t) => t.item.signingPersonType === "User");
  const otherSigned = targets.every((t) => t.item.signingPersonType !== "User");
  if (!userSigned && !otherSigned) return { error: "Sign your own and the customer’s signatures separately." };
  return { targets, signer: userSigned ? ("user" as const) : ("other" as const) };
}

/** Records verified signatures; closes the report when every visible signature is signed. Returns whether it closed. */
export function recordSignatures(reportId: string, entries: Record<string, SignatureEntry>): { closed: boolean } {
  const row = getReportRow(reportId);
  if (!row || row.status !== "draft") return { closed: false };
  const detail = toDetail(row);
  const signatures = { ...detail.signatures, ...entries };
  const required = requiredSignatures(detail.checklist, detail.items);
  const complete = required.length > 0 && required.every((s) => signatures[s.item.id]);
  const t = now();
  db()
    .prepare("UPDATE reports SET signatures_json = ?, status = ?, closed_at = ?, updated_at = ? WHERE id = ?")
    .run(JSON.stringify(signatures), complete ? "closed" : "draft", complete ? t : null, t, reportId);
  return { closed: complete };
}

/** For checklists without any Signature item: the user closes the report with one SMS code. */
export function closeWithoutSignatureItems(reportId: string) {
  const t = now();
  db().prepare("UPDATE reports SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ? AND status = 'draft'").run(t, t, reportId);
}

// ---------------------------------------------------------------------------------------------
// History and reopening

export function addReportEvent(
  reportId: string,
  actor: { id: string | null; name: string },
  type: ReportEventType,
  reason: string | null = null,
  details: Record<string, unknown> | null = null,
) {
  db()
    .prepare("INSERT INTO report_events (id, report_id, user_id, actor_name, type, reason, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(newId(), reportId, actor.id, actor.name, type, reason, details ? JSON.stringify(details) : null, now());
}

export function listReportEvents(reportId: string): ReportEvent[] {
  return db()
    .prepare("SELECT * FROM report_events WHERE report_id = ? ORDER BY created_at, rowid")
    .all(reportId)
    .map((e) => ({
      id: String(e.id),
      type: e.type as ReportEventType,
      actorName: String(e.actor_name),
      reason: e.reason ? String(e.reason) : null,
      details: parseJson<Record<string, unknown> | null>(e.details_json, null),
      createdAt: Number(e.created_at),
    }));
}

/** The owner of a report and admins may reopen it after it was closed. */
export const canReopen = (user: AppUser, row: Row) => row.status === "closed" && canAccess(user, row);

/**
 * Turns a closed report back into a draft so mistakes can be fixed. Every signature confirmed the
 * old content, so all are removed (kept in the history) and the report has to be signed again.
 */
export function reopenReport(reportId: string, actor: AppUser, reason: string) {
  const row = getReportRow(reportId);
  if (!row || row.status !== "closed") return false;
  const previous = Object.values(parseJson<Record<string, SignatureEntry>>(row.signatures_json, {}));
  db().prepare("UPDATE reports SET status = 'draft', closed_at = NULL, signatures_json = '{}', updated_at = ? WHERE id = ? AND status = 'closed'").run(now(), reportId);
  addReportEvent(reportId, { id: actor.id, name: `${actor.firstName} ${actor.lastName}` }, "reopened", reason, { previousSignatures: previous });
  return true;
}

export function hasSignatureItems(row: Row) {
  const detail = toDetail(row);
  return requiredSignatures(detail.checklist, detail.items).length > 0;
}

export async function deleteReport(id: string) {
  db().prepare("DELETE FROM reports WHERE id = ?").run(id);
  await fs.rm(path.join(UPLOADS_DIR, id), { recursive: true, force: true });
}

// Reports currently being generated. On globalThis so every route bundle sees the same set.
const g = globalThis as unknown as { __siteVisitGenerating?: Set<string> };
export const generatingReports: Set<string> = (g.__siteVisitGenerating ??= new Set<string>());
export const isGenerating = (id: string) => generatingReports.has(id);
