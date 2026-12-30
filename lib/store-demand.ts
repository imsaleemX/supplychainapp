// Store demand (issue #39): what a store should ask for, and what it asked for.
// Pure functions, so they can be tested.
//
// The file has no item × store sales yet, so a store's sales of an item are
// estimated: the item's sales × the store's share of that brand's 2026 units
// (from the "Monthly Unit brand wise Sales" sheet).

import { annualise, MAX_GROWTH, MIN_GROWTH, type Item } from "./cover.ts";

/** A request above suggested × this is flagged as excess (owner: "highlight over the suggested qty"; 20% leeway). */
export const OVER_LIMIT = 1.2;

export type DemandLine = {
  code: string;
  name: string;
  brand: string;
  vendor: string;
  collection: string;
  /** The store's share of the brand's 2026 units (0.1 = 10%). */
  share: number;
  /** Estimated units this store sold (item units × share). */
  myQty25: number;
  myQty26: number;
  /** Units sold by all stores: 2023, 2024, 2025 and 2026 so far. */
  allQty: [number, number, number, number];
  allQty26: number;
  /** 2026 scaled up to a full year, and the 2027 forecast (all stores). */
  annual26: number;
  forecast27: number;
  /** The growth set in Settings, used for the forecast (0.1 = +10%). */
  growth: number;
  /** Average units a month in 2026 so far (all stores, and this store estimated). */
  allMonthly: number;
  myMonthly: number;
  /** Forecast units per week, all stores. */
  weekly: number;
  /** Stock in the warehouse and all other locations (the file has one total). */
  stock: number;
  /** Estimated split of that total (null when the file has no stock shares). */
  warehouseStock: number | null;
  storesStock: number | null;
  /**
   * Forward cover in weeks for the whole company: total stock ÷ the average
   * units sold a week in 2026 so far (owner: from YTD sales qty and available
   * stock, quantities only). Null when nothing sold in 2026.
   */
  forwardCover: number | null;
  /** System suggestion for this store for the order window. */
  suggested: number;
};

/**
 * The items a store can ask for: those of the brands it sells, that sold in
 * 2025 or 2026 or have stock. Suggested qty = the item's forecast weekly
 * demand (same rule as the rest of the app: 2026 pace × (1 + the growth set in
 * Settings), shaped by the brand's Ramadan / Hajj pattern over the window)
 * × the store's share × the order window in weeks.
 */
export function storeLines(
  items: Item[],
  shares: Record<string, number>,
  dataDate: Date,
  windowWeeks: number,
  /** Share of stock in warehouses (see warehouseShare), or null. */
  whShare: number | null = null,
  /** 2027 growth set in Settings (0.1 = +10%). Only 2026 is used (owner, 11 Dec 2026). */
  growthSetting = 0,
  /** Brand → how much it sells a week over the order window vs an average week (Ramadan / Hajj; lib/seasons.ts). */
  seasonFactor: (brand: string | undefined, weeks: number) => number = () => 1,
): DemandLine[] {
  const growth = Math.min(MAX_GROWTH, Math.max(MIN_GROWTH, growthSetting));
  const lines: DemandLine[] = [];
  for (const i of items) {
    const share = shares[i.brand ?? ""] ?? 0;
    if (share <= 0) continue;
    const stock = Math.max(i.stockQty, 0);
    if (i.qty26 <= 0 && i.qty25 <= 0 && stock <= 0) continue;
    const annual = annualise(Math.max(i.qty26, 0), dataDate);
    // An average week of 2027, shaped by the brand's Ramadan / Hajj pattern over the order window.
    const weekly = ((annual * (1 + growth)) / 52) * seasonFactor(i.brand, windowWeeks);
    lines.push({
      code: i.code,
      name: i.name,
      brand: i.brand ?? "",
      vendor: i.vendor,
      collection: i.collection && i.collection !== "-" ? i.collection : "",
      share,
      myQty25: Math.round(Math.max(i.qty25, 0) * share),
      myQty26: Math.round(Math.max(i.qty26, 0) * share),
      allQty: [Math.max(i.qty23, 0), Math.max(i.qty24, 0), Math.max(i.qty25, 0), Math.max(i.qty26, 0)],
      allQty26: Math.max(i.qty26, 0),
      annual26: annual,
      forecast27: annual * (1 + growth),
      allMonthly: annual / 12,
      myMonthly: (annual / 12) * share,
      growth,
      weekly,
      stock,
      warehouseStock: whShare === null ? null : Math.round(stock * whShare),
      storesStock: whShare === null ? null : stock - Math.round(stock * whShare),
      forwardCover: annual > 0 ? stock / (annual / 52) : null,
      suggested: Math.max(0, Math.round(weekly * share * windowWeeks)),
    });
  }
  return lines.sort((a, b) => b.suggested - a.suggested || b.myQty26 - a.myQty26 || a.name.localeCompare(b.name));
}

// ---------- column filters on the store table ----------

export type StockPreset = "all" | "in" | "out" | "low";
export type ColumnFilters = {
  /** Part of the item name, code or collection ("" = any). */
  item: string;
  /** Vendors to show (null = all vendors). */
  vendors: string[] | null;
  /** Total stock: a quick choice, and an optional min / max (units). */
  stock: StockPreset;
  stockMin: number | null;
  stockMax: number | null;
};
export const NO_FILTERS: ColumnFilters = { item: "", vendors: null, stock: "all", stockMin: null, stockMax: null };
/** Forward cover under this many weeks counts as low (shown in red). */
export const LOW_COVER_WEEKS = 4;

export const filtersOn = (f: ColumnFilters) => ({
  item: f.item.trim() !== "",
  vendor: f.vendors !== null,
  stock: f.stock !== "all" || f.stockMin !== null || f.stockMax !== null,
});

/** Keeps the lines that pass every column filter, in the same order. */
export function filterLines(lines: DemandLine[], f: ColumnFilters): DemandLine[] {
  const q = f.item.trim().toLowerCase();
  const vendors = f.vendors ? new Set(f.vendors) : null;
  return lines.filter((l) => {
    if (q && !`${l.name} ${l.code} ${l.collection}`.toLowerCase().includes(q)) return false;
    if (vendors && !vendors.has(l.vendor)) return false;
    if (f.stock === "in" && l.stock <= 0) return false;
    if (f.stock === "out" && l.stock > 0) return false;
    if (f.stock === "low" && !(l.forwardCover !== null && l.forwardCover < LOW_COVER_WEEKS)) return false;
    if (f.stockMin !== null && l.stock < f.stockMin) return false;
    if (f.stockMax !== null && l.stock > f.stockMax) return false;
    return true;
  });
}

// ---------- sorting the store table ----------

export type SortKey =
  | "name"
  | "vendor"
  | "myQty25"
  | "myQty26"
  | "allQty26"
  | "myMonthly"
  | "allMonthly"
  | "warehouseStock"
  | "storesStock"
  | "stock"
  | "forwardCover"
  | "suggested"
  | "requested";
export type SortDir = "asc" | "desc";

/** Text columns start A→Z; number columns start with the biggest. */
export const firstDir = (key: SortKey): SortDir => (key === "name" || key === "vendor" ? "asc" : "desc");

/** One shared comparer for text: A→Z ignoring capitals and accents (fast for thousands of rows). */
const collator = new Intl.Collator(undefined, { sensitivity: "base" });

/**
 * Sorts lines by one column. Text is sorted alphabetically, numbers by size.
 * Missing values (no stock split, a blank vendor) always go last. Ties show
 * the store's best sellers first (My sales '26), then go by item name, so the
 * default order (Suggested, highest first) matches the list as built.
 * `requested` gives the store's qty per item code.
 */
export function sortLines(lines: DemandLine[], key: SortKey, dir: SortDir, requested: Record<string, number> = {}): DemandLine[] {
  const sign = dir === "asc" ? 1 : -1;
  const value = (l: DemandLine): string | number | null => {
    const v = key === "requested" ? (requested[l.code] ?? 0) : l[key];
    return v === "" ? null : v;
  };
  return [...lines].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === null || vb === null) {
      if (va !== vb) return va === null ? 1 : -1;
    } else {
      const c = typeof va === "string" ? collator.compare(va, vb as string) : va - (vb as number);
      if (c !== 0) return c * sign;
    }
    return b.myQty26 - a.myQty26 || collator.compare(a.name, b.name) || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
  });
}

/** How far a request is over the suggestion: null when within the limit, else the excess units. */
export function excess(requested: number, suggested: number): number | null {
  if (requested <= 0) return null;
  if (requested > suggested * OVER_LIMIT) return requested - suggested;
  return null;
}

// ---------- warehouse first (owner, 13 Dec 2026) ----------

export type RequestSplit = {
  /** What the store needs (the qty it typed). */
  need: number;
  /** The part the warehouse can cover: the store gets it by transfer. */
  fromWarehouse: number;
  /** Only the rest goes to Commercial. */
  toCommercial: number;
  /** The suggestion minus what the warehouse can cover: what Commercial is expected to get. */
  commercialSuggested: number;
  /** Units above commercialSuggested when over the limit (see excess), else null. */
  over: number | null;
};

/**
 * A store asks Commercial only for what the warehouse can't cover (owner: "only
 * place the order to commercial if the stock is not available in warehouse").
 * Each store is compared with the whole warehouse stock of the item. With no
 * warehouse estimate (null) everything goes to Commercial.
 */
export function splitRequest(need: number, suggested: number, warehouseStock: number | null): RequestSplit {
  const wh = warehouseStock === null ? 0 : Math.max(0, warehouseStock);
  const n = Math.max(0, need);
  const fromWarehouse = Math.min(n, wh);
  const toCommercial = n - fromWarehouse;
  const commercialSuggested = Math.max(0, suggested - wh);
  return { need: n, fromWarehouse, toCommercial, commercialSuggested, over: excess(toCommercial, commercialSuggested) };
}

// ---------- requests saved per store ----------

export type DemandRequest = { qty: number; note: string; updatedAt: string };
export type StoreDemand = { requests: Record<string, DemandRequest>; submittedAt: string | null };
/** Store code → its demand. */
export type AllDemand = Record<string, StoreDemand>;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Reads saved demand, keeping only well-formed requests. */
export function parseDemand(raw: unknown): AllDemand {
  const out: AllDemand = {};
  if (!isObject(raw)) return out;
  for (const [store, d] of Object.entries(raw)) {
    if (!isObject(d) || !isObject(d.requests)) continue;
    const requests: Record<string, DemandRequest> = {};
    for (const [code, r] of Object.entries(d.requests)) {
      if (isObject(r) && Number.isSafeInteger(r.qty) && (r.qty as number) > 0 && typeof r.updatedAt === "string") {
        requests[code] = { qty: r.qty as number, note: typeof r.note === "string" ? r.note : "", updatedAt: r.updatedAt };
      }
    }
    out[store] = { requests, submittedAt: typeof d.submittedAt === "string" ? d.submittedAt : null };
  }
  return out;
}

/** Sets (qty > 0) or removes (qty 0) one request. Any change re-opens a submitted demand. */
export function withRequest(all: AllDemand, store: string, code: string, qty: number, note: string, now: string): AllDemand {
  const current = all[store] ?? { requests: {}, submittedAt: null };
  const requests = { ...current.requests };
  if (qty > 0) requests[code] = { qty, note, updatedAt: now };
  else delete requests[code];
  return { ...all, [store]: { requests, submittedAt: null } };
}

/** Removes a store's requests for the given items (for example items no longer in the file). */
export function withoutRequests(all: AllDemand, store: string, codes: string[]): AllDemand {
  const current = all[store];
  if (!current || !codes.some((c) => c in current.requests)) return all;
  const requests = { ...current.requests };
  for (const c of codes) delete requests[c];
  return { ...all, [store]: { requests, submittedAt: null } };
}

// ---------- one change sent to the shared database ----------

/** The most units one request may ask for: stops a typing slip from being saved for everyone. */
export const MAX_REQUEST_QTY = 1_000_000;

export type DemandChange =
  | { action: "set"; code: string; qty: number; note: string }
  | { action: "remove"; codes: string[] }
  | { action: "submit" };

/** Reads a change sent by a browser. Null when it is not well formed. */
export function parseDemandChange(raw: unknown): DemandChange | null {
  if (!isObject(raw)) return null;
  const isCode = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 100;
  if (raw.action === "submit") return { action: "submit" };
  if (raw.action === "remove") {
    return Array.isArray(raw.codes) && raw.codes.every(isCode) ? { action: "remove", codes: raw.codes } : null;
  }
  if (raw.action !== "set" || !isCode(raw.code)) return null;
  const { qty } = raw;
  if (typeof qty !== "number" || !Number.isSafeInteger(qty) || qty < 0 || qty > MAX_REQUEST_QTY) return null;
  if (typeof raw.note !== "string" || raw.note.length > 1000) return null;
  return { action: "set", code: raw.code, qty, note: raw.note };
}
