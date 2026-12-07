"use client";

// Browser storage shared by every page: the uploaded Excel data and the
// planning settings. Saved in localStorage, so it stays after a reload.

import { useSyncExternalStore } from "react";
import { readSheet } from "read-excel-file/browser";
import { rowsToItems, type Item } from "./cover.ts";
import { DEFAULT_APP_SETTINGS, parseSettings, type AppSettings } from "./settings.ts";

const KEY_ITEMS = "cover-dashboard:items";
const KEY_META = "cover-dashboard:meta";
const KEY_SETTINGS = "planning:settings";
const DEMO_FILE = "/demo/sales-stock.xlsx";

// ---------- small store helper ----------

function createStore<T>(initial: T, init?: () => void) {
  let value = initial;
  let started = false;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T) {
      value = next;
      listeners.forEach((l) => l());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (!started && init) {
        started = true;
        init();
      }
      return () => listeners.delete(listener);
    },
  };
}

/** Today's date in the user's own time zone, as YYYY-MM-DD. */
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// ---------- uploaded data ----------

export type DataMeta = {
  /** Where the data came from, shown in the header. */
  label: string;
  /** Upload date as YYYY-MM-DD (default "data as of" date). */
  uploadDate: string | null;
};

export type DataState =
  | { status: "loading" }
  | { status: "empty"; error?: string }
  | { status: "ready"; items: Item[]; meta: DataMeta; error?: string };

const LOADING: DataState = { status: "loading" };

const dataStore = createStore<DataState>(LOADING, () => void loadSaved());

async function readExcel(file: Blob): Promise<Item[]> {
  return rowsToItems((await readSheet(file)) as unknown[][]);
}

function readMeta(): DataMeta {
  const raw = localStorage.getItem(KEY_META);
  try {
    const m = JSON.parse(raw ?? "");
    if (m && typeof m.label === "string" && typeof m.uploadDate === "string") {
      return { label: m.label, uploadDate: m.uploadDate };
    }
  } catch {
    // Older versions saved the label as plain text, without an upload date.
  }
  // No upload date saved: use today, and remember it so it stays the same.
  // The "data as of" date can be corrected in Settings.
  const meta = { label: raw && !raw.startsWith("{") ? raw : "Saved upload", uploadDate: todayIso() };
  try {
    localStorage.setItem(KEY_META, JSON.stringify(meta));
  } catch {
    // Can't save: today's date is still used for this visit.
  }
  return meta;
}

async function loadSaved() {
  try {
    const saved = localStorage.getItem(KEY_ITEMS);
    if (saved) {
      dataStore.set({ status: "ready", items: JSON.parse(saved), meta: readMeta() });
      return;
    }
    // No upload yet: use the local demo file if there is one (never committed).
    const res = await fetch(DEMO_FILE);
    if (res.ok) {
      const items = await readExcel(await res.blob());
      dataStore.set({
        status: "ready",
        items,
        meta: { label: "Demo file (sales-stock.xlsx)", uploadDate: todayIso() },
      });
      return;
    }
    dataStore.set({ status: "empty" });
  } catch (e) {
    dataStore.set({ status: "empty", error: e instanceof Error ? e.message : String(e) });
  }
}

export async function uploadExcel(file: File) {
  const previous = dataStore.get();
  dataStore.set(LOADING);
  try {
    const items = await readExcel(file);
    const meta: DataMeta = {
      label: `${file.name} · uploaded ${new Date().toLocaleString()}`,
      uploadDate: todayIso(),
    };
    let error: string | undefined;
    try {
      localStorage.setItem(KEY_ITEMS, JSON.stringify(items));
      localStorage.setItem(KEY_META, JSON.stringify(meta));
    } catch {
      error = "File loaded, but it is too large to save in this browser.";
    }
    dataStore.set({ status: "ready", items, meta, error });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    dataStore.set(previous.status === "ready" ? { ...previous, error } : { status: "empty", error });
  }
}

export function clearUpload() {
  localStorage.removeItem(KEY_ITEMS);
  localStorage.removeItem(KEY_META);
  dataStore.set(LOADING);
  void loadSaved();
}

export function useData(): DataState {
  return useSyncExternalStore(dataStore.subscribe, dataStore.get, () => LOADING);
}

// ---------- planning settings ----------

const settingsStore = createStore<AppSettings>(DEFAULT_APP_SETTINGS, () => {
  try {
    const saved = localStorage.getItem(KEY_SETTINGS);
    if (saved) settingsStore.set(parseSettings(JSON.parse(saved)));
  } catch {
    // Broken saved settings: keep the defaults.
  }
});

export function updateSettings(change: (s: AppSettings) => AppSettings) {
  const next = change(settingsStore.get());
  settingsStore.set(next);
  try {
    localStorage.setItem(KEY_SETTINGS, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the change still applies until the page is closed.
  }
}

export function resetSettings() {
  localStorage.removeItem(KEY_SETTINGS);
  settingsStore.set(DEFAULT_APP_SETTINGS);
}

export function useSettings(): AppSettings {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.get, () => DEFAULT_APP_SETTINGS);
}

// ---------- draft orders (issue #6 adds lines, issue #7 builds the order) ----------

const KEY_DRAFTS = "orders:drafts";

export type DraftLine = {
  code: string;
  name: string;
  /** Suggested quantity when the line was added; editable in the draft order. */
  qty: number;
  unitCost: number;
};

/** Vendor name → row key → line. */
export type Drafts = Record<string, Record<string, DraftLine>>;

const NO_DRAFTS: Drafts = {};

const draftStore = createStore<Drafts>(NO_DRAFTS, () => {
  try {
    const saved = localStorage.getItem(KEY_DRAFTS);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === "object") draftStore.set(parsed);
    }
  } catch {
    // Broken saved drafts: start empty.
  }
});

function saveDrafts(next: Drafts) {
  draftStore.set(next);
  try {
    localStorage.setItem(KEY_DRAFTS, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the draft still works until the page is closed.
  }
}

export function addToDraft(vendor: string, key: string, line: DraftLine) {
  const all = draftStore.get();
  saveDrafts({ ...all, [vendor]: { ...all[vendor], [key]: line } });
}

export function removeFromDraft(vendor: string, key: string) {
  const all = draftStore.get();
  const lines = { ...all[vendor] };
  delete lines[key];
  const next = { ...all, [vendor]: lines };
  if (Object.keys(lines).length === 0) delete next[vendor];
  saveDrafts(next);
}

export function useDrafts(): Drafts {
  return useSyncExternalStore(draftStore.subscribe, draftStore.get, () => NO_DRAFTS);
}
