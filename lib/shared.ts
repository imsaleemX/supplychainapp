// Browser side of the shared database (issue #38): who is signed in, and the
// calls to the app's own API routes (app/api). The database itself is SQLite on
// the server (lib/db.ts). On Vercel there is none: the app keeps its data in
// the browser, as before.

import { createStore } from "./create-store.ts";
import type { DemandChange } from "./store-demand.ts";

/** True when the app saves to the shared database and needs a login (set in next.config.ts). */
export const sharedEnabled = process.env.NEXT_PUBLIC_SHARED_DB === "1";

// ---------- who is signed in ----------

export type Profile = { email: string; role: "commercial" | "store"; storeCode: string | null; name: string | null };

export type Session =
  | { status: "off" } // no shared database: no login
  | { status: "loading" }
  | { status: "signed-out"; noUsersYet: boolean }
  | { status: "signed-in"; user: Profile };

export const sessionStore = createStore<Session>(sharedEnabled ? { status: "loading" } : { status: "off" }, () => {
  if (sharedEnabled) void readSession();
});

async function readSession() {
  try {
    const res = await fetch("/api/me", { cache: "no-store" });
    const me = (await res.json()) as { user: Profile | null; noUsersYet?: boolean };
    sessionStore.set(me.user ? { status: "signed-in", user: me.user } : { status: "signed-out", noUsersYet: Boolean(me.noUsersYet) });
  } catch {
    sessionStore.set({ status: "signed-out", noUsersYet: false });
  }
}

/** Resolves once we know who is signed in (at once when there is no shared database). */
export function whenSessionKnown(): Promise<Session> {
  sessionStore.load();
  return new Promise((resolve) => {
    const done = () => {
      const s = sessionStore.get();
      if (s.status === "loading") return false;
      resolve(s);
      return true;
    };
    if (done()) return;
    const stop = sessionStore.subscribe(() => {
      if (done()) stop();
    });
  });
}

export const isCommercial = (s: Session) => s.status === "signed-in" && s.user.role === "commercial";

export async function signIn(email: string, password: string): Promise<string | null> {
  try {
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (res.ok) return null;
    return res.status === 401 ? "Wrong email or password." : "Could not sign in. Try again.";
  } catch {
    return "Could not reach the app server. Is it running?";
  }
}

export async function signOut() {
  await fetch("/api/logout", { method: "POST" }).catch(() => {});
  // A full reload on purpose: it clears the previous person's data from memory.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = "/login";
}

// ---------- save problems (shown in the top bar) ----------

export const sharedErrorStore = createStore<string | null>(null);

async function call<T>(what: string, url: string, init?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: "no-store", ...init });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      sharedErrorStore.set(`Could not ${what}: ${body?.error ?? `error ${res.status}`}`);
      return null;
    }
    return (await res.json()) as T;
  } catch {
    sharedErrorStore.set(`Could not ${what}: the app server did not answer.`);
    return null;
  }
}

const putJson = (body: unknown): RequestInit => ({
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

// ---------- the uploaded data ----------

export type Dataset<T> = { label: string; uploadDate: string; payload: T };

/** The latest upload: "full" for the commercial team, "store" (no costs) for everyone. */
export function loadDataset<T>(kind: "full" | "store"): Promise<Dataset<T> | null> {
  return call<Dataset<T> | null>("load the data", `/api/data?kind=${kind}`);
}

/**
 * Saves a new upload for everyone. The server builds the store copy (no costs)
 * from the full data itself. Returns an error message, or null when saved.
 */
export async function saveDatasets(label: string, uploadDate: string, full: unknown, stores: unknown): Promise<string | null> {
  const ok = await call<{ ok: true }>("save the file for everyone", "/api/data", putJson({ label, uploadDate, full, stores }));
  return ok ? null : sharedErrorStore.get();
}

// ---------- store requests ----------

/** Every store's requests for the commercial team, or the store's own. Null when they could not be loaded. */
export function loadDemand(): Promise<unknown> {
  return call<unknown>("load the store requests", "/api/demand");
}

/** Saves one change to a store's requests. Returns false when it was not saved (the top bar says why). */
export async function saveDemandChange(store: string, change: DemandChange): Promise<boolean> {
  return (await call("save the store request", "/api/demand", putJson({ store, change }))) !== null;
}

// ---------- shared team data (settings, drafts, orders) ----------

/**
 * The saved value: { ok: true, value: null } when nothing is saved yet, and
 * { ok: false } when it could not be loaded. The two must never be mixed up,
 * or an empty default would be saved over the team's data.
 */
export async function loadShared(key: string): Promise<{ ok: true; value: unknown } | { ok: false }> {
  const res = await call<{ value: unknown }>("load the shared data", `/api/shared/${encodeURIComponent(key)}`);
  return res ? { ok: true, value: res.value ?? null } : { ok: false };
}

/** Saves a value for the team. Returns false when it was not saved (the top bar says why). */
export async function saveShared(key: string, value: unknown): Promise<boolean> {
  return (await call("save your change for the team", `/api/shared/${encodeURIComponent(key)}`, putJson({ value }))) !== null;
}
