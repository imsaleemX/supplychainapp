"use client";

// Browser storage shared by every page: the uploaded Excel data and the
// planning settings. Saved in localStorage, so it stays after a reload.

import { useSyncExternalStore } from "react";
import { readSheet } from "read-excel-file/browser";
import { rowsToItems, type Item } from "./cover.ts";
import { createStore } from "./create-store.ts";
import { parseDrafts, type DraftLine, type Drafts } from "./drafts.ts";
import { parseOrders, withStatus, type Order } from "./orders.ts";
import { DEFAULT_APP_SETTINGS, parseSettings, type AppSettings } from "./settings.ts";

const KEY_ITEMS = "cover-dashboard:items";
const KEY_META = "cover-dashboard:meta";
const KEY_SETTINGS = "planning:settings";
const DEMO_FILE = "/demo/sales-stock.xlsx";
const DEMO_LABEL = "Demo file (sales-stock.xlsx)";
/** Made-up sample data, committed, so the live site shows something before an upload. */
const SAMPLE_FILE = "/sample/sample-sales-stock.xlsx";
export const SAMPLE_LABEL = "Sample data (made up)";
/** True for the built-in demo or sample data (not something the user uploaded). */
export const isBuiltInData = (label: string) => label === DEMO_LABEL || label === SAMPLE_LABEL;

/** Today's date in the user's own time zone, as YYYY-MM-DD. */
export const todayIso = () => {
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
    // If it is missing or can't be read, carry on with the sample instead.
    try {
      const res = await fetch(DEMO_FILE);
      if (res.ok) {
        const items = await readExcel(await res.blob());
        dataStore.set({ status: "ready", items, meta: { label: DEMO_LABEL, uploadDate: todayIso() } });
        return;
      }
    } catch {
      // Fall through to the sample.
    }
    // Otherwise (e.g. on the live site): the made-up sample data.
    const sample = await fetch(SAMPLE_FILE);
    if (sample.ok) {
      const items = await readExcel(await sample.blob());
      dataStore.set({
        status: "ready",
        items,
        // The sample is an export "as of" 7 Dec 2026.
        meta: { label: SAMPLE_LABEL, uploadDate: "2026-12-07" },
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
  settingsStore.load();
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

export type { DraftLine, Drafts };

const NO_DRAFTS: Drafts = {};

const draftStore = createStore<Drafts>(NO_DRAFTS, () => {
  try {
    const saved = localStorage.getItem(KEY_DRAFTS);
    if (saved) {
      // Only well-formed lines are kept, so broken saved data can't show "NaN units".
      draftStore.set(parseDrafts(JSON.parse(saved)));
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
  draftStore.load();
  const all = draftStore.get();
  saveDrafts({ ...all, [vendor]: { ...all[vendor], [key]: line } });
}

export function removeFromDraft(vendor: string, key: string) {
  draftStore.load();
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

/** Replaces a vendor's whole draft (used to pre-fill a new draft). */
export function setDraft(vendor: string, lines: Record<string, DraftLine>) {
  draftStore.load();
  const next = { ...draftStore.get() };
  if (Object.keys(lines).length) next[vendor] = lines;
  else delete next[vendor];
  saveDrafts(next);
}

/** Changes one line's quantity (only whole numbers above 0 are saved). */
export function updateDraftQty(vendor: string, key: string, qty: number) {
  draftStore.load();
  const line = draftStore.get()[vendor]?.[key];
  if (line && Number.isSafeInteger(qty) && qty > 0) addToDraft(vendor, key, { ...line, qty });
}

// ---------- confirmed orders (issue #7 saves them, issue #8 lists them) ----------

const KEY_ORDERS = "orders:confirmed";
const NO_ORDERS: Order[] = [];

const orderStore = createStore<Order[]>(NO_ORDERS, () => {
  try {
    const saved = localStorage.getItem(KEY_ORDERS);
    if (saved) orderStore.set(parseOrders(JSON.parse(saved)));
  } catch {
    // Broken saved orders: start empty.
  }
});

/** Saves the order as On order and clears that vendor's draft. */
export function confirmOrder(order: Order) {
  // Load saved orders first, or a new order would replace them (no page shows orders yet).
  orderStore.load();
  saveOrders([...orderStore.get(), order]);
  setDraft(order.vendor, {});
}

export function useOrders(): Order[] {
  return useSyncExternalStore(orderStore.subscribe, orderStore.get, () => NO_ORDERS);
}

function saveOrders(next: Order[]) {
  orderStore.set(next);
  try {
    localStorage.setItem(KEY_ORDERS, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the change is kept until the page is closed.
  }
}

/** Marks an order received (its quantity stops counting as on order), or open again to undo. */
export function setOrderStatus(id: string, status: Order["status"]) {
  orderStore.load();
  saveOrders(withStatus(orderStore.get(), id, status, todayIso()));
}

// ---------- today's date, read in the browser only ----------

const noSubscribe = () => () => {};

/** Today's date (YYYY-MM-DD) in the browser; null while the page is pre-rendered on the server. */
export function useToday(): string | null {
  return useSyncExternalStore(noSubscribe, todayIso, () => null);
}
