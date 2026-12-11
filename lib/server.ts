// Server helpers for the API routes (issue #38): the open database and who is
// asking. Only imported by files in app/api.

import type { DatabaseSync } from "node:sqlite";
import type { NextRequest } from "next/server";
import { openDb, userForToken, type User } from "./db.ts";

export const SESSION_COOKIE = "sid";

/** True only when started with SHARED_DB=1 (and never on Vercel, whose disk is not kept). */
export const dbEnabled = process.env.NEXT_PUBLIC_SHARED_DB === "1";

const DB_FILE = process.env.DATABASE_FILE || "data/app.db";

// One connection per server process (kept across hot reloads in development).
const g = globalThis as { __appDb?: DatabaseSync };

export function db(): DatabaseSync {
  if (!dbEnabled) throw new Error("The shared database is off.");
  g.__appDb ??= openDb(DB_FILE);
  return g.__appDb;
}

export function currentUser(request: NextRequest): User | null {
  return userForToken(db(), request.cookies.get(SESSION_COOKIE)?.value);
}

export const json = (body: unknown, status = 200) => Response.json(body, { status });
export const off = () => json({ error: "The shared database is off." }, 404);
export const notSignedIn = () => json({ error: "Sign in first." }, 401);
export const notAllowed = () => json({ error: "You are not allowed to do this." }, 403);
