"use client";

// Browser storage shared by every page: the uploaded Excel data and the
// planning settings. Saved in localStorage, so it stays after a reload.

import { useMemo, useSyncExternalStore } from "react";
import readXlsxFile from "read-excel-file/browser";
import type { Item } from "./cover.ts";
import { withRecentSales, type BrandMonths } from "./recent-sales.ts";
import { brandsOf, packItems, readWorkbook, unpackItems, type Workbook } from "./workbook.ts";
import { createStore } from "./create-store.ts";
import { parseDrafts, type DraftLine, type Drafts } from "./drafts.ts";
import { parseOrders, withStatus, type Order } from "./orders.ts";
import { DEFAULT_APP_SETTINGS, isoToDate, parseSettings, resolveDataDate, type AppSettings } from "./settings.ts";

const KEY_ITEMS = "cover-dashboard:items";
const KEY_META = "cover-dashboard:meta";
const KEY_BRAND_MONTHS = "cover-dashboard:brand-months";
const KEY_BRAND = "planning:brand";
const KEY_SETTINGS = "planning:settings";
const DEMO_FILE = "/demo/sales-stock.xlsx";
const DEMO_LABEL = "Demo file (sales-stock.xlsx)";
/** Made-up sample data, committed, so the live site shows something before an upload. */
const SAMPLE_FILE = "/sample/sample-sales-stock.xlsx";
export const SAMPLE_LABEL = "Sample data (made up)";
/** The "data as of" date of the sample file. */
export const SAMPLE_DATA_DATE = "2026-12-10";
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

/** The data as read from the file, before the brand filter. */
type RawState =
  | { status: "loading" }
  | { status: "empty"; error?: string }
  | { status: "ready"; items: Item[]; brandMonths: BrandMonths | null; meta: DataMeta; error?: string };

export type DataState =
  | { status: "loading" }
  | { status: "empty"; error?: string }
  | {
      status: "ready";
      /** Items of the chosen brand (all brands when none is chosen). */
      items: Item[];
      meta: DataMeta;
      /** Every brand in the file, A→Z (empty for a file without a Brand column). */
      brands: string[];
      /** 2026 sales per brand per month, when the file has that sheet. */
      brandMonths: BrandMonths | null;
      error?: string;
    };

const LOADING: RawState = { status: "loading" };

const dataStore = createStore<RawState>(LOADING, () => void loadSaved());

async function readExcel(file: Blob): Promise<Workbook> {
  const sheets = await readXlsxFile(file);
  return readWorkbook(sheets.map((s) => ({ name: s.sheet, rows: s.data as unknown[][] })));
}

function readBrandMonths(): BrandMonths | null {
  try {
    return JSON.parse(localStorage.getItem(KEY_BRAND_MONTHS) ?? "null");
  } catch {
    return null;
  }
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
      dataStore.set({ status: "ready", items: unpackItems(JSON.parse(saved)), brandMonths: readBrandMonths(), meta: readMeta() });
      return;
    }
    // No upload yet: use the local demo file if there is one (never committed).
    // If it is missing or can't be read, carry on with the sample instead.
    try {
      const res = await fetch(DEMO_FILE);
      if (res.ok) {
        const book = await readExcel(await res.blob());
        dataStore.set({ status: "ready", ...book, meta: { label: DEMO_LABEL, uploadDate: todayIso() } });
        return;
      }
    } catch {
      // Fall through to the sample.
    }
    // Otherwise (e.g. on the live site): the made-up sample data.
    const sample = await fetch(SAMPLE_FILE);
    if (sample.ok) {
      const book = await readExcel(await sample.blob());
      dataStore.set({
        status: "ready",
        ...book,
        // The sample is an export "as of" 10 Dec 2026.
        meta: { label: SAMPLE_LABEL, uploadDate: SAMPLE_DATA_DATE },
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
    const book = await readExcel(file);
    const meta: DataMeta = {
      label: `${file.name} · uploaded ${new Date().toLocaleString()}`,
      uploadDate: todayIso(),
    };
    let error: string | undefined;
    try {
      localStorage.setItem(KEY_ITEMS, JSON.stringify(packItems(book.items)));
      localStorage.setItem(KEY_BRAND_MONTHS, JSON.stringify(book.brandMonths));
      localStorage.setItem(KEY_META, JSON.stringify(meta));
    } catch {
      localStorage.removeItem(KEY_ITEMS);
      localStorage.removeItem(KEY_BRAND_MONTHS);
      error = "File loaded, but it is too large to save in this browser: upload it again after a reload.";
    }
    dataStore.set({ status: "ready", ...book, meta, error });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    dataStore.set(previous.status === "ready" ? { ...previous, error } : { status: "empty", error });
  }
}

export function clearUpload() {
  localStorage.removeItem(KEY_ITEMS);
  localStorage.removeItem(KEY_META);
  localStorage.removeItem(KEY_BRAND_MONTHS);
  dataStore.set(LOADING);
  void loadSaved();
}

/**
 * The loaded data, ready to use: recent sales filled in for the multi-brand
 * file (from the "data as of" date) and only the chosen brand's items.
 * Pass allBrands for pages that must see every item (open orders).
 */
export function useData({ allBrands = false }: { allBrands?: boolean } = {}): DataState {
  const raw = useSyncExternalStore(dataStore.subscribe, dataStore.get, () => LOADING);
  const settings = useSettings();
  const chosen = useBrand();
  const dataDate = raw.status === "ready" ? resolveDataDate(settings, raw.meta.uploadDate) : null;
  const all = useMemo(
    () => (raw.status === "ready" && dataDate ? withRecentSales(raw.items, raw.brandMonths, isoToDate(dataDate)) : null),
    [raw, dataDate],
  );
  const brands = useMemo(() => (all ? brandsOf(all) : []), [all]);
  const brand = !allBrands && brands.includes(chosen) ? chosen : null;
  return useMemo((): DataState => {
    if (raw.status !== "ready") return raw;
    if (!all) return { status: "loading" };
    return {
      status: "ready",
      items: brand ? all.filter((i) => i.brand === brand) : all,
      meta: raw.meta,
      brands,
      brandMonths: raw.brandMonths,
      error: raw.error,
    };
  }, [raw, all, brand, brands]);
}

// ---------- chosen brand (all pages) ----------

/** "" = all brands. */
const brandStore = createStore<string>("", () => {
  try {
    brandStore.set(localStorage.getItem(KEY_BRAND) ?? "");
  } catch {
    // No storage: all brands.
  }
});

export function setBrand(brand: string) {
  brandStore.load();
  brandStore.set(brand);
  try {
    localStorage.setItem(KEY_BRAND, brand);
  } catch {
    // Not saved: still applies until the page is reloaded.
  }
}

export function useBrand(): string {
  return useSyncExternalStore(brandStore.subscribe, brandStore.get, () => "");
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
