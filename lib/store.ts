"use client";

// Browser storage shared by every page: the uploaded Excel data and the
// planning settings. Saved in localStorage, so it stays after a reload.

import { useEffect, useMemo, useSyncExternalStore } from "react";
import readXlsxFile from "read-excel-file/browser";
import type { Item } from "./cover.ts";
import { withRecentSales, type BrandMonths } from "./recent-sales.ts";
import { brandsOf, packItems, readWorkbook, unpackItems, type Workbook } from "./workbook.ts";
import type { FullData, Store, StoreBrandQty, StoreMonths, StoreView } from "./stores.ts";
import { parseDemand, withoutRequests, withRequest, type AllDemand, type DemandChange } from "./store-demand.ts";
import { createStore } from "./create-store.ts";
import { isCommercial, loadDataset, loadDemand, loadShared, saveDatasets, saveDemandChange, saveShared, sharedEnabled, sharedErrorStore, whenSessionKnown } from "./shared.ts";

export { sharedEnabled };
import { parseDrafts, type DraftLine, type Drafts } from "./drafts.ts";
import { parseOrders, withStatus, type Order } from "./orders.ts";
import { DEFAULT_APP_SETTINGS, isoToDate, parseSettings, resolveDataDate, type AppSettings } from "./settings.ts";

const KEY_ITEMS = "cover-dashboard:items";
const KEY_META = "cover-dashboard:meta";
const KEY_BRAND_MONTHS = "cover-dashboard:brand-months";
/** The store list and each store's 2026 units per brand (issue #39). */
const KEY_STORE_DATA = "cover-dashboard:stores";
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
  | {
      status: "ready";
      items: Item[];
      brandMonths: BrandMonths | null;
      stores?: Store[];
      storeBrandQty?: StoreBrandQty | null;
      storeMonths?: StoreMonths | null;
      whShare?: number | null;
      meta: DataMeta;
      error?: string;
    };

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
      /** Stores from the unit-wise sheet (empty when the file has none). */
      stores: Store[];
      /** 2026 units per store per brand, when the file has the monthly unit sheet. */
      storeBrandQty: StoreBrandQty | null;
      /** 2026 units per store per month, when the file has the monthly unit sheet. */
      storeMonths: StoreMonths | null;
      /** The warehouses' share of all stock, when the server worked it out (store logins); else undefined. */
      whShare?: number | null;
      error?: string;
    };

const LOADING: RawState = { status: "loading" };

const dataStore = createStore<RawState>(LOADING, () => void loadSaved());

async function readExcel(file: Blob): Promise<Workbook> {
  const sheets = await readXlsxFile(file);
  return readWorkbook(sheets.map((s) => ({ name: s.sheet, rows: s.data as unknown[][] })));
}

function readStoreData(): { stores: Store[]; storeBrandQty: StoreBrandQty | null; storeMonths: StoreMonths | null } {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY_STORE_DATA) ?? "null");
    return {
      stores: Array.isArray(saved?.stores) ? saved.stores : [],
      storeBrandQty: saved?.storeBrandQty ?? null,
      storeMonths: saved?.storeMonths ?? null,
    };
  } catch {
    return { stores: [], storeBrandQty: null, storeMonths: null };
  }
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

/** What is saved in the shared database for the commercial team (kind "full"); older saves have no store figures. */
type FullPayload = Pick<FullData, "items" | "brandMonths"> & Partial<Omit<FullData, "items" | "brandMonths">>;

async function loadSaved() {
  try {
    if (sharedEnabled) {
      // Shared data: only the commercial team reads the full file. A store
      // gets its own view, with the settings its suggestions need.
      const session = await whenSessionKnown();
      if (session.status === "signed-in" && session.user.role === "store") {
        const view = await loadDataset<StoreView>("store");
        if (!view) {
          dataStore.set({ status: "empty" });
          return;
        }
        const { items, brandMonths, stores, storeBrandQty, whShare, planning } = view.payload;
        settingsStore.set(parseSettings(planning));
        dataStore.set({
          status: "ready",
          items: unpackItems(items),
          brandMonths,
          stores,
          storeBrandQty,
          whShare,
          meta: { label: view.label, uploadDate: view.uploadDate },
        });
        return;
      }
      const saved = isCommercial(session) ? await loadDataset<FullPayload>("full") : null;
      dataStore.set(
        saved
          ? {
              status: "ready",
              items: unpackItems(saved.payload.items),
              brandMonths: saved.payload.brandMonths ?? null,
              stores: Array.isArray(saved.payload.stores) ? saved.payload.stores : [],
              storeBrandQty: saved.payload.storeBrandQty ?? null,
              storeMonths: saved.payload.storeMonths ?? null,
              meta: { label: saved.label, uploadDate: saved.uploadDate },
            }
          : { status: "empty" },
      );
      return;
    }
    const saved = localStorage.getItem(KEY_ITEMS);
    if (saved) {
      dataStore.set({
        status: "ready",
        items: unpackItems(JSON.parse(saved)),
        brandMonths: readBrandMonths(),
        ...readStoreData(),
        meta: readMeta(),
      });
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
    if (sharedEnabled) {
      // Saved for everyone: the server keeps the full file for commercial and
      // builds a copy without costs for the stores.
      const failed = await saveDatasets(
        meta.label,
        meta.uploadDate!,
        {
          items: packItems(book.items),
          brandMonths: book.brandMonths,
          stores: book.stores,
          storeBrandQty: book.storeBrandQty,
          storeMonths: book.storeMonths,
        } satisfies FullPayload,
        book.stores,
      );
      dataStore.set({ status: "ready", ...book, meta, error: failed ?? undefined });
      return;
    }
    try {
      localStorage.setItem(KEY_ITEMS, JSON.stringify(packItems(book.items)));
      localStorage.setItem(KEY_BRAND_MONTHS, JSON.stringify(book.brandMonths));
      localStorage.setItem(KEY_STORE_DATA, JSON.stringify({ stores: book.stores, storeBrandQty: book.storeBrandQty, storeMonths: book.storeMonths }));
      localStorage.setItem(KEY_META, JSON.stringify(meta));
    } catch {
      localStorage.removeItem(KEY_ITEMS);
      localStorage.removeItem(KEY_BRAND_MONTHS);
      localStorage.removeItem(KEY_STORE_DATA);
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
  localStorage.removeItem(KEY_STORE_DATA);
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
      stores: raw.stores ?? [],
      storeBrandQty: raw.storeBrandQty ?? null,
      storeMonths: raw.storeMonths ?? null,
      whShare: raw.whShare,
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

// ---------- saved values shared by the team ----------

/**
 * A value saved in localStorage, or in the shared database (shared_state) when
 * it is on. Without the database every change is applied and saved at once, as
 * before.
 *
 * With the database (reviews of PR #42 and #43):
 * - Each change is queued. The queue handles one change at a time per value,
 *   so saves reach the server in order.
 * - Before saving, the latest value is fetched again and the change is applied
 *   to it, so a change made by a colleague since this page loaded is kept.
 * - Once the first load has finished, a change also shows on screen at once
 *   (the settings boxes need that). Before it, the screen waits for the saved
 *   value, so it never flashes the defaults.
 * - If the latest value can't be loaded, nothing is saved (an empty default
 *   must never be saved over the team's data) and the top bar says why.
 */
function persisted<T>(key: string, parse: (v: unknown) => T, initial: T) {
  let queue: Promise<void> = Promise.resolve();
  let waiting = 0;
  let loaded = false;

  type Latest = { value: T } | { problem: string };

  /** The latest saved value from the server, or why it can't be used. */
  async function latest(): Promise<Latest> {
    const session = await whenSessionKnown();
    // Only the commercial team may read and change the shared data.
    if (!isCommercial(session)) return { problem: "Only the commercial team can change this." };
    const res = await loadShared(key);
    if (!res.ok) return { problem: "the team's latest data could not be loaded. Reload the page and try again." };
    if (res.value === null) return { value: initial }; // nothing saved yet
    try {
      return { value: parse(res.value) };
    } catch {
      return { problem: "the saved data could not be read. Ask whoever manages the app to check the database." };
    }
  }

  function enqueue(job: () => Promise<void>) {
    waiting++;
    queue = queue
      .then(job)
      .catch(() => {
        sharedErrorStore.set("Your last change was not saved: something went wrong. Reload the page and try again.");
      })
      .finally(() => {
        waiting--;
      });
  }

  const store = createStore<T>(initial, () => {
    if (sharedEnabled) {
      enqueue(async () => {
        const saved = await latest();
        // Only show it when no change of this person is still waiting.
        if ("value" in saved && waiting === 1) store.set(saved.value);
        loaded = true;
      });
      return;
    }
    try {
      const saved = localStorage.getItem(key);
      if (saved) store.set(parse(JSON.parse(saved)));
    } catch {
      // Broken saved value: keep the default.
    }
  });

  return {
    store,
    /** Applies a change on screen and saves it on top of the latest saved value. */
    change(fn: (current: T) => T) {
      store.load();
      if (!sharedEnabled) {
        const next = fn(store.get());
        store.set(next);
        try {
          localStorage.setItem(key, JSON.stringify(next));
        } catch {
          // Storage full or blocked: the change still applies until the page is closed.
        }
        return;
      }
      if (loaded) {
        try {
          store.set(fn(store.get()));
        } catch {
          sharedErrorStore.set("Your last change was not saved: something went wrong. Reload the page and try again.");
          return;
        }
      }
      enqueue(async () => {
        const saved = await latest();
        if (!("value" in saved)) {
          sharedErrorStore.set(`Your last change was not saved: ${saved.problem}`);
          return;
        }
        const next = fn(saved.value); // if this throws, enqueue reports it
        // Show the merged value, unless a newer change is already waiting (it will show its own).
        if (waiting === 1) store.set(next);
        if (await saveShared(key, next)) clearSaveError();
      });
    },
  };
}

/** A successful save clears an old "not saved" message from the top bar. */
function clearSaveError() {
  const shown = sharedErrorStore.get();
  if (shown && (shown.startsWith("Your last change was not saved") || shown.startsWith("Could not save your change"))) {
    sharedErrorStore.set(null);
  }
}

// ---------- planning settings ----------

const savedSettings = persisted<AppSettings>(KEY_SETTINGS, parseSettings, DEFAULT_APP_SETTINGS);
const settingsStore = savedSettings.store;

export function updateSettings(change: (s: AppSettings) => AppSettings) {
  savedSettings.change(change);
}

export function resetSettings() {
  savedSettings.change(() => DEFAULT_APP_SETTINGS);
}

export function useSettings(): AppSettings {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.get, () => DEFAULT_APP_SETTINGS);
}

// ---------- draft orders (issue #6 adds lines, issue #7 builds the order) ----------

const KEY_DRAFTS = "orders:drafts";

export type { DraftLine, Drafts };

const NO_DRAFTS: Drafts = {};

// Only well-formed lines are kept, so broken saved data can't show "NaN units".
const drafts = persisted<Drafts>(KEY_DRAFTS, parseDrafts, NO_DRAFTS);
const draftStore = drafts.store;

export function addToDraft(vendor: string, key: string, line: DraftLine) {
  drafts.change((all) => ({ ...all, [vendor]: { ...all[vendor], [key]: line } }));
}

export function removeFromDraft(vendor: string, key: string) {
  drafts.change((all) => {
    const lines = { ...all[vendor] };
    delete lines[key];
    const next = { ...all, [vendor]: lines };
    if (Object.keys(lines).length === 0) delete next[vendor];
    return next;
  });
}

export function useDrafts(): Drafts {
  return useSyncExternalStore(draftStore.subscribe, draftStore.get, () => NO_DRAFTS);
}

/** Replaces a vendor's whole draft (used to pre-fill a new draft). */
export function setDraft(vendor: string, lines: Record<string, DraftLine>) {
  drafts.change((all) => {
    const next = { ...all };
    if (Object.keys(lines).length) next[vendor] = lines;
    else delete next[vendor];
    return next;
  });
}

/** Changes one line's quantity (only whole numbers above 0 are saved). */
export function updateDraftQty(vendor: string, key: string, qty: number) {
  if (!Number.isSafeInteger(qty) || qty <= 0) return;
  drafts.change((all) => {
    const line = all[vendor]?.[key];
    return line ? { ...all, [vendor]: { ...all[vendor], [key]: { ...line, qty } } } : all;
  });
}

// ---------- confirmed orders (issue #7 saves them, issue #8 lists them) ----------

const KEY_ORDERS = "orders:confirmed";
const NO_ORDERS: Order[] = [];

const orders = persisted<Order[]>(KEY_ORDERS, parseOrders, NO_ORDERS);
const orderStore = orders.store;

/** Saves the order as On order and clears that vendor's draft. */
export function confirmOrder(order: Order) {
  orders.change((all) => [...all, order]);
  setDraft(order.vendor, {});
}

export function useOrders(): Order[] {
  return useSyncExternalStore(orderStore.subscribe, orderStore.get, () => NO_ORDERS);
}

/** Marks an order received (its quantity stops counting as on order), or open again to undo. */
export function setOrderStatus(id: string, status: Order["status"]) {
  orders.change((all) => withStatus(all, id, status, todayIso()));
}

// ---------- store demand (issue #39): in this browser, or in the shared database when it is on ----------

const KEY_DEMAND = "store-demand:requests";
const KEY_DEMAND_STORE = "store-demand:store";
const NO_DEMAND: AllDemand = {};

const demandStore = createStore<AllDemand>(NO_DEMAND, () => {
  if (sharedEnabled) {
    refreshDemand();
    return;
  }
  try {
    const saved = localStorage.getItem(KEY_DEMAND);
    if (saved) demandStore.set(parseDemand(JSON.parse(saved)));
  } catch {
    // Broken saved demand: start empty.
  }
});

// With the shared database, loads and saves go one at a time, in order.
let demandQueue: Promise<void> = Promise.resolve();
let demandWaiting = 0;
/** How many saves failed: a submit clicked before a failed save must not go through. */
let demandFailures = 0;

function enqueueDemand(job: () => Promise<void>) {
  demandWaiting++;
  demandQueue = demandQueue
    .then(job)
    .catch(() => sharedErrorStore.set("Something went wrong with the store requests. Reload the page and try again."))
    .finally(() => {
      demandWaiting--;
    });
}

/** Loads the latest requests from the shared database (does nothing without it). */
export function refreshDemand() {
  if (!sharedEnabled) return;
  enqueueDemand(async () => {
    if ((await whenSessionKnown()).status !== "signed-in") return;
    const saved = await loadDemand();
    // Not while a change is waiting: it would disappear from the screen for a moment.
    if (saved !== null && demandWaiting === 1) demandStore.set(parseDemand(saved));
  });
}

/** Shows a change at once and saves it: in this browser, or in the shared database. */
function changeDemand(next: AllDemand, store: string, change: DemandChange) {
  demandStore.set(next);
  if (!sharedEnabled) {
    try {
      localStorage.setItem(KEY_DEMAND, JSON.stringify(next));
    } catch {
      // Storage full or blocked: the change still applies until the page is closed.
    }
    return;
  }
  const failuresBefore = demandFailures;
  enqueueDemand(async () => {
    if (change.action === "submit" && demandFailures !== failuresBefore) {
      sharedErrorStore.set("Your demand was not submitted: an earlier change could not be saved. Check your quantities and submit again.");
      refreshDemand();
      return;
    }
    if (await saveDemandChange(store, change)) return;
    demandFailures++;
    // Show what is really saved, not the change that failed.
    refreshDemand();
  });
}

export function useDemand(): AllDemand {
  // Shared: fetch again when the page opens or gets the focus back, so other people's changes show.
  useEffect(() => {
    if (!sharedEnabled) return;
    refreshDemand();
    window.addEventListener("focus", refreshDemand);
    return () => window.removeEventListener("focus", refreshDemand);
  }, []);
  return useSyncExternalStore(demandStore.subscribe, demandStore.get, () => NO_DEMAND);
}

/** Sets a store's requested qty for an item (0 removes it). */
export function setRequest(store: string, code: string, qty: number, note: string) {
  demandStore.load();
  changeDemand(withRequest(demandStore.get(), store, code, qty, note, new Date().toISOString()), store, { action: "set", code, qty, note });
}

/** Removes a store's requests for items that are no longer in the file. */
export function removeRequests(store: string, codes: string[]) {
  demandStore.load();
  changeDemand(withoutRequests(demandStore.get(), store, codes), store, { action: "remove", codes });
}

/** Marks a store's demand as submitted to the commercial team. */
export function submitDemand(store: string) {
  demandStore.load();
  const all = demandStore.get();
  changeDemand({ ...all, [store]: { requests: all[store]?.requests ?? {}, submittedAt: new Date().toISOString() } }, store, { action: "submit" });
}

/** The store chosen on the store page (remembered in this browser). */
const chosenStore = createStore<string>("", () => {
  try {
    chosenStore.set(localStorage.getItem(KEY_DEMAND_STORE) ?? "");
  } catch {
    // No storage: no store chosen.
  }
});

export function useChosenStore(): string {
  return useSyncExternalStore(chosenStore.subscribe, chosenStore.get, () => "");
}

export function chooseStore(code: string) {
  chosenStore.load();
  chosenStore.set(code);
  try {
    localStorage.setItem(KEY_DEMAND_STORE, code);
  } catch {
    // Not saved: still applies until the page is reloaded.
  }
}

// ---------- today's date, read in the browser only ----------

const noSubscribe = () => () => {};

/** Today's date (YYYY-MM-DD) in the browser; null while the page is pre-rendered on the server. */
export function useToday(): string | null {
  return useSyncExternalStore(noSubscribe, todayIso, () => null);
}
