// The shared database (issue #38): one SQLite file on the machine that runs the
// app. Server code only (route handlers in app/api and scripts). Uses Node's
// built-in SQLite, so no extra package.
//
// Tables:
//   users          email, scrambled password, role ('commercial' or 'store') and store code
//   sessions       who is signed in (a random token kept in a browser cookie)
//   datasets       the latest upload: kind 'full' (commercial) and 'store' (no costs)
//   shared_state   settings, open orders and order drafts of the commercial team
//   demand_rounds, demand_lines, demand_submissions   what each store asks for, and when it submitted

import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { AllDemand, DemandChange } from "./store-demand.ts";

export type Role = "commercial" | "store";
export type User = { id: number; email: string; role: Role; storeCode: string | null; name: string | null };

/** How long a sign-in lasts. */
const SESSION_DAYS = 30;

export function openDb(file: string): DatabaseSync {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON;");
  if (file !== ":memory:") db.exec("PRAGMA journal_mode = WAL;");
  migrate(db);
  return db;
}

function migrate(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('commercial', 'store')),
      store_code TEXT,
      name TEXT,
      CHECK (role = 'commercial' OR store_code IS NOT NULL)
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS datasets (
      kind TEXT PRIMARY KEY CHECK (kind IN ('full', 'store')),
      label TEXT NOT NULL,
      upload_date TEXT NOT NULL,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by INTEGER REFERENCES users (id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS shared_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by INTEGER REFERENCES users (id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS demand_rounds (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'locked')),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS demand_lines (
      round_id INTEGER NOT NULL REFERENCES demand_rounds (id) ON DELETE CASCADE,
      store_code TEXT NOT NULL,
      item_code TEXT NOT NULL,
      qty INTEGER NOT NULL CHECK (qty >= 0),
      note TEXT,
      updated_at TEXT NOT NULL,
      updated_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
      PRIMARY KEY (round_id, store_code, item_code)
    );
    CREATE TABLE IF NOT EXISTS demand_submissions (
      round_id INTEGER NOT NULL REFERENCES demand_rounds (id) ON DELETE CASCADE,
      store_code TEXT NOT NULL,
      submitted_at TEXT NOT NULL,
      submitted_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
      PRIMARY KEY (round_id, store_code)
    );
  `);
}

// ---------- passwords ----------

/** Scrambles a password (scrypt with a random salt); the password itself is never stored. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(actual, expected);
}

// ---------- users and sessions ----------

type UserRow = { id: number; email: string; role: Role; store_code: string | null; name: string | null };
const toUser = (r: UserRow): User => ({ id: r.id, email: r.email, role: r.role, storeCode: r.store_code, name: r.name });

/** Adds a person, or updates them when the email exists (new password, role and store). */
export function saveUser(
  db: DatabaseSync,
  u: { email: string; password: string; role: Role; storeCode?: string | null; name?: string | null },
): User {
  if (u.password.length < 8) throw new Error("The password must have at least 8 characters.");
  if (u.role === "store" && !u.storeCode) throw new Error("A store user needs a store code.");
  const storeCode = u.role === "store" ? String(u.storeCode) : null;
  db.prepare(
    `INSERT INTO users (email, password_hash, role, store_code, name) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (email) DO UPDATE SET password_hash = excluded.password_hash, role = excluded.role,
       store_code = excluded.store_code, name = excluded.name`,
  ).run(u.email.trim(), hashPassword(u.password), u.role, storeCode, u.name ?? null);
  // Changing someone's password or role signs them out everywhere.
  const row = db.prepare("SELECT id, email, role, store_code, name FROM users WHERE email = ?").get(u.email.trim()) as UserRow;
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(row.id);
  return toUser(row);
}

export function countUsers(db: DatabaseSync): number {
  return (db.prepare("SELECT count(*) AS n FROM users").get() as { n: number }).n;
}

/** Checks the password and starts a session. Returns the session token, or null. */
export function signIn(db: DatabaseSync, email: string, password: string, now = new Date()): string | null {
  const row = db
    .prepare("SELECT id, password_hash FROM users WHERE email = ?")
    .get(email.trim()) as { id: number; password_hash: string } | undefined;
  if (!row || !verifyPassword(password, row.password_hash)) return null;
  const token = randomBytes(32).toString("hex");
  const expires = new Date(now.getTime() + SESSION_DAYS * 86_400_000).toISOString();
  db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)").run(token, row.id, expires);
  return token;
}

export function userForToken(db: DatabaseSync, token: string | undefined, now = new Date()): User | null {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.role, u.store_code, u.name FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ?`,
    )
    .get(token, now.toISOString()) as UserRow | undefined;
  return row ? toUser(row) : null;
}

export function signOut(db: DatabaseSync, token: string | undefined) {
  if (token) db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
}

// ---------- uploaded data ----------

export type DatasetKind = "full" | "store";
export type Dataset = { label: string; uploadDate: string; payload: unknown };

export function getDataset(db: DatabaseSync, kind: DatasetKind): Dataset | null {
  const row = db.prepare("SELECT label, upload_date, payload FROM datasets WHERE kind = ?").get(kind) as
    | { label: string; upload_date: string; payload: string }
    | undefined;
  return row ? { label: row.label, uploadDate: row.upload_date, payload: JSON.parse(row.payload) } : null;
}

/** Replaces the upload: both copies at once, or neither. */
export function saveDatasets(db: DatabaseSync, userId: number, label: string, uploadDate: string, full: unknown, store: unknown) {
  const now = new Date().toISOString();
  const put = db.prepare(
    `INSERT INTO datasets (kind, label, upload_date, payload, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (kind) DO UPDATE SET label = excluded.label, upload_date = excluded.upload_date,
       payload = excluded.payload, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  );
  db.exec("BEGIN");
  try {
    put.run("full", label, uploadDate, JSON.stringify(full), now, userId);
    put.run("store", label, uploadDate, JSON.stringify(store), now, userId);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// ---------- shared team data ----------

/** The only keys the app may save (commercial team). */
export const SHARED_KEYS = ["planning:settings", "orders:drafts", "orders:confirmed"] as const;
export const isSharedKey = (k: string): k is (typeof SHARED_KEYS)[number] => (SHARED_KEYS as readonly string[]).includes(k);

export function getShared(db: DatabaseSync, key: string): unknown {
  const row = db.prepare("SELECT value FROM shared_state WHERE key = ?").get(key) as { value: string } | undefined;
  return row ? JSON.parse(row.value) : null;
}

export function putShared(db: DatabaseSync, userId: number, key: string, value: unknown) {
  db.prepare(
    `INSERT INTO shared_state (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  ).run(key, JSON.stringify(value), new Date().toISOString(), userId);
}

// ---------- store demand ----------

/** The round stores are filling in now (made the first time it is needed). */
function openRound(db: DatabaseSync): number {
  const row = db.prepare("SELECT id FROM demand_rounds WHERE status = 'open' ORDER BY id DESC LIMIT 1").get() as { id: number } | undefined;
  if (row) return row.id;
  return Number(db.prepare("INSERT INTO demand_rounds (name, created_at) VALUES ('Current', ?)").run(new Date().toISOString()).lastInsertRowid);
}

/** The saved requests: of one store, or of every store (null). */
export function getDemand(db: DatabaseSync, storeCode: string | null): AllDemand {
  const round = openRound(db);
  const out: AllDemand = {};
  const of = (store: string) => (out[store] ??= { requests: {}, submittedAt: null });
  const lines = db
    .prepare("SELECT store_code, item_code, qty, note, updated_at FROM demand_lines WHERE round_id = ? AND (? IS NULL OR store_code = ?)")
    .all(round, storeCode, storeCode) as { store_code: string; item_code: string; qty: number; note: string | null; updated_at: string }[];
  for (const l of lines) of(l.store_code).requests[l.item_code] = { qty: l.qty, note: l.note ?? "", updatedAt: l.updated_at };
  const submitted = db
    .prepare("SELECT store_code, submitted_at FROM demand_submissions WHERE round_id = ? AND (? IS NULL OR store_code = ?)")
    .all(round, storeCode, storeCode) as { store_code: string; submitted_at: string }[];
  for (const s of submitted) of(s.store_code).submittedAt = s.submitted_at;
  return out;
}

/** Saves one change for one store. Changing a request re-opens a submitted demand. */
export function changeDemand(db: DatabaseSync, userId: number, storeCode: string, change: DemandChange) {
  const now = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    const round = openRound(db);
    if (change.action === "submit") {
      db.prepare(
        `INSERT INTO demand_submissions (round_id, store_code, submitted_at, submitted_by) VALUES (?, ?, ?, ?)
         ON CONFLICT (round_id, store_code) DO UPDATE SET submitted_at = excluded.submitted_at, submitted_by = excluded.submitted_by`,
      ).run(round, storeCode, now, userId);
    } else {
      const remove = db.prepare("DELETE FROM demand_lines WHERE round_id = ? AND store_code = ? AND item_code = ?");
      if (change.action === "remove") for (const code of change.codes) remove.run(round, storeCode, code);
      else if (change.qty === 0) remove.run(round, storeCode, change.code);
      else
        db.prepare(
          `INSERT INTO demand_lines (round_id, store_code, item_code, qty, note, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (round_id, store_code, item_code) DO UPDATE SET qty = excluded.qty, note = excluded.note,
             updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
        ).run(round, storeCode, change.code, change.qty, change.note, now, userId);
      db.prepare("DELETE FROM demand_submissions WHERE round_id = ? AND store_code = ?").run(round, storeCode);
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
