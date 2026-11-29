/**
 * Local SQLite store (Node's built-in `node:sqlite`, no extra dependency).
 * Holds users, login sessions, reports, saved checklist templates, recorded transcriptions and pending sign requests.
 * The file lives in ./data/ (git-ignored). ClickHouse stays the analytics/telemetry store.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { hashPassword } from "./passwords";

export const DATA_DIR = path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.SITEVISIT_DATA_DIR ?? "data");
export const UPLOADS_DIR = path.join(DATA_DIR, "uploads");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
  password_hash TEXT NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 1,
  temp_password_expires_at INTEGER,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  created_at INTEGER NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('otp', 'set_password', 'active')),
  verify_request_id TEXT,
  otp_attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'closed')),
  checklist_json TEXT NOT NULL,
  transcript_json TEXT,
  voice_notes_json TEXT,
  photos_json TEXT NOT NULL DEFAULT '[]',
  result_json TEXT,
  items_json TEXT NOT NULL DEFAULT '{}',
  signatures_json TEXT NOT NULL DEFAULT '{}',
  run_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  closed_at INTEGER
);
CREATE INDEX IF NOT EXISTS reports_owner ON reports(owner_id, updated_at);

CREATE TABLE IF NOT EXISTS checklists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  checklist_json TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS transcriptions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  language TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  transcript_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS transcriptions_owner ON transcriptions(owner_id, created_at);

CREATE TABLE IF NOT EXISTS sign_requests (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  item_ids_json TEXT NOT NULL,
  phone TEXT NOT NULL,
  verify_request_id TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- Audit trail per report: who signed, closed or reopened it, when and why.
CREATE TABLE IF NOT EXISTS report_events (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id),
  actor_name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('signed', 'closed', 'reopened')),
  reason TEXT,
  details_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS report_events_report ON report_events(report_id, created_at);

-- Pending "reopen a closed report" requests, confirmed with an SMS code.
CREATE TABLE IF NOT EXISTS reopen_requests (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  verify_request_id TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
`;

/** Adds columns introduced after a database was first created. */
function migrate(conn: DatabaseSync) {
  const has = (table: string, column: string) =>
    conn.prepare(`SELECT 1 AS ok FROM pragma_table_info('${table}') WHERE name = ?`).get(column) !== undefined;
  if (!has("sign_requests", "signer_name")) conn.exec("ALTER TABLE sign_requests ADD COLUMN signer_name TEXT");
}

const globalForDb = globalThis as unknown as { __siteVisitDb?: DatabaseSync };

export function db(): DatabaseSync {
  if (globalForDb.__siteVisitDb) return globalForDb.__siteVisitDb;
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const conn = new DatabaseSync(path.join(DATA_DIR, "sitevisit.db"));
  conn.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  conn.exec(SCHEMA);
  migrate(conn);
  seedAdmin(conn);
  globalForDb.__siteVisitDb = conn;
  return conn;
}

/**
 * Creates the first admin from env vars if no admin exists yet. The password is a one-time
 * temporary password: the admin must replace it on first login (after the SMS code step).
 */
function seedAdmin(conn: DatabaseSync) {
  const existing = conn.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
  if (existing) return;
  const phone = process.env.ADMIN_PHONE?.trim();
  const tempPassword = process.env.ADMIN_TEMP_PASSWORD?.trim();
  if (!phone || !tempPassword) {
    console.warn("[db] No admin user yet. Set ADMIN_PHONE and ADMIN_TEMP_PASSWORD in .env.local and restart.");
    return;
  }
  conn
    .prepare(
      `INSERT INTO users (id, username, email, first_name, last_name, phone, role, password_hash, must_change_password, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'admin', ?, 1, ?)`,
    )
    .run(
      crypto.randomUUID(),
      process.env.ADMIN_USERNAME?.trim() || "admin",
      process.env.ADMIN_EMAIL?.trim() || "admin@localhost",
      process.env.ADMIN_FIRST_NAME?.trim() || "Admin",
      process.env.ADMIN_LAST_NAME?.trim() || "User",
      phone,
      hashPassword(tempPassword),
      Date.now(),
    );
  console.info("[db] Seeded admin user from environment.");
}

export const now = () => Date.now();
export const newId = () => crypto.randomUUID();

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || !value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
