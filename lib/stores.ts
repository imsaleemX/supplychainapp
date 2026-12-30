// Stores (units) and the "store copy" of the data (issue #38).
// Pure functions, so they can be tested. The store copy is what store users
// may read: quantities, no costs, sales values or GP.

import type { Item } from "./cover.ts";
import type { BrandMonths } from "./recent-sales.ts";
import { packItems, unpackItems, type PackedItems } from "./workbook.ts";
import type { AppSettings } from "./settings.ts";

export type Store = {
  code: string;
  name: string;
  segment: string;
  /** Sales value in 2026 so far, from the unit-wise sheet (used to sort the store list). */
  sales26?: number;
  /** The unit's share of all stock (0.1 = 10%), from the "STK Cont.%" column. */
  stockShare?: number;
};

/** Units sold in 2026 per store per brand: store code → brand → units. */
export type StoreBrandQty = Record<string, Record<string, number>>;
/** Units sold in 2026 per store per month (all brands): store code → [Jan … Dec]. */
export type StoreMonths = Record<string, number[]>;

/**
 * Reads the stores from the unit-wise sheet (columns "Unit Segment",
 * "Unit Code", "Unit"). Returns null when the sheet is not that one.
 */
export function parseStores(rows: unknown[][]): Store[] | null {
  const headerAt = rows.findIndex((r) => r.some((c) => String(c ?? "").trim() === "Unit Code"));
  if (headerAt < 0) return null;
  const header = rows[headerAt].map((c) => String(c ?? "").trim());
  const code = header.indexOf("Unit Code");
  const name = header.indexOf("Unit");
  const segment = header.indexOf("Unit Segment");
  const sales = header.indexOf("Sales 2026");
  const stock = header.indexOf("STK Cont.%");
  if (name < 0) return null;
  const seen = new Set<string>();
  const stores: Store[] = [];
  for (const r of rows.slice(headerAt + 1)) {
    const c = String(r[code] ?? "").trim();
    if (!c || seen.has(c)) continue;
    seen.add(c);
    const store: Store = { code: c, name: String(r[name] ?? "").trim(), segment: segment >= 0 ? String(r[segment] ?? "").trim() : "" };
    if (sales >= 0 && typeof r[sales] === "number" && Number.isFinite(r[sales])) store.sales26 = r[sales] as number;
    if (stock >= 0 && typeof r[stock] === "number" && Number.isFinite(r[stock]) && (r[stock] as number) >= 0) store.stockShare = r[stock] as number;
    stores.push(store);
  }
  return stores;
}

/** A warehouse unit: its segment is "WH" or "WHS" (as a whole word, not "Wholesale") or its name says warehouse. */
export const isWarehouse = (s: Store) => /^whs?\b/i.test(s.segment) || /warehouse/i.test(s.name);

/**
 * The share of stock held in warehouses (0.74 = 74%), from each unit's share
 * of all stock. The file has one stock total per item, so this one share is
 * used to split every item's stock: an estimate until the item × location
 * export arrives. Null when the file has no stock shares.
 */
export function warehouseShare(stores: Store[]): number | null {
  let all = 0;
  let wh = 0;
  for (const s of stores) {
    if (!s.stockShare) continue;
    all += s.stockShare;
    if (isWarehouse(s)) wh += s.stockShare;
  }
  return all > 0 ? wh / all : null;
}

const norm = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Reads the "Monthly Unit brand wise Sales" sheet: row 1 has the store code
 * of each column, row 2 the metric (sales value, QTY'26, GP, ASP), row 3 the
 * brand, then one row per month. Adds up each store's 2026 units per brand.
 * Returns null when the sheet is not that one.
 */
export function parseStoreBrandQty(rows: unknown[][]): StoreBrandQty | null {
  if (norm(rows[0]?.[0]) !== "unitcode") return null;
  const brandRow = rows.findIndex((r) => norm(r[0]) === "brand");
  if (brandRow < 1) return null;
  const units = rows[0];
  const metrics = rows[brandRow - 1];
  const brands = rows[brandRow];
  const out: StoreBrandQty = {};
  for (let c = 1; c < brands.length; c++) {
    if (!norm(metrics[c]).startsWith("qty")) continue;
    const unit = String(units[c] ?? "").trim();
    const brand = String(brands[c] ?? "").trim();
    // A "Total" column is not a store: counting it would halve every store's share.
    if (!unit || !brand || norm(unit).includes("total")) continue;
    let qty = 0;
    for (const r of rows.slice(brandRow + 1)) {
      if (norm(r[0]) === "month") continue;
      const v = r[c];
      if (typeof v === "number" && Number.isFinite(v)) qty += v;
    }
    out[unit] ??= {};
    out[unit][brand] = (out[unit][brand] ?? 0) + qty;
  }
  return Object.keys(out).length ? out : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A month label as 0 (Jan) … 11 (Dec): "Jan", "January", a real Excel date, or 1–12. -1 when it is not a month. */
export function monthIndex(v: unknown): number {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.getUTCMonth();
  if (typeof v === "number") return Number.isInteger(v) && v >= 1 && v <= 12 ? v - 1 : -1;
  return MONTHS.indexOf(norm(v).slice(0, 3));
}

/**
 * Reads the same "Monthly Unit brand wise Sales" sheet as parseStoreBrandQty,
 * but keeps the months: each store's 2026 units per month, all brands added
 * up. Total columns are skipped. Returns null when the sheet is not that one.
 */
export function parseStoreMonths(rows: unknown[][]): StoreMonths | null {
  if (norm(rows[0]?.[0]) !== "unitcode") return null;
  const brandRow = rows.findIndex((r) => norm(r[0]) === "brand");
  if (brandRow < 1) return null;
  const units = rows[0];
  const metrics = rows[brandRow - 1];
  const out: StoreMonths = {};
  for (let c = 1; c < rows[brandRow].length; c++) {
    if (!norm(metrics[c]).startsWith("qty")) continue;
    const unit = String(units[c] ?? "").trim();
    if (!unit || !String(rows[brandRow][c] ?? "").trim() || norm(unit).includes("total")) continue;
    const months = (out[unit] ??= Array(12).fill(0));
    for (const r of rows.slice(brandRow + 1)) {
      const m = monthIndex(r[0]);
      const v = r[c];
      if (m >= 0 && typeof v === "number" && Number.isFinite(v)) months[m] += v;
    }
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Each store's share of each brand's 2026 units (0.1 = 10%), worked out from
 * the units of all stores. Returns, for one store, brand → share.
 */
export function storeShares(qty: StoreBrandQty, storeCode: string): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const brands of Object.values(qty)) {
    for (const [b, q] of Object.entries(brands)) if (q > 0) totals[b] = (totals[b] ?? 0) + q;
  }
  const shares: Record<string, number> = {};
  for (const [b, q] of Object.entries(qty[storeCode] ?? {})) if (q > 0 && totals[b] > 0) shares[b] = q / totals[b];
  return shares;
}

/** The item fields a store user may see. */
export const STORE_FIELDS = [
  "code",
  "name",
  // Vendor names are fine for stores; only costs and values are hidden (owner, 11 Dec 2026).
  "vendor",
  "brand",
  "collection",
  "itemGroup",
  "department",
  "itemClass",
  "qty23",
  "qty24",
  "qty25",
  "qty26",
  "stockQty",
] as const;

export type StoreCopy = { items: PackedItems; stores: Store[] };

/** Builds the store copy: only the allowed fields of each item, plus the store list. */
export function makeStoreCopy(items: Item[], stores: Store[]): StoreCopy {
  const safe = items.map((i) => {
    const out: Record<string, unknown> = {};
    for (const f of STORE_FIELDS) if (i[f] !== undefined) out[f] = i[f];
    return out as Item;
  });
  return { items: packItems(safe), stores };
}

/** Every item field the app knows (lib/cover.ts Item). An upload with any other field is refused. */
export const ITEM_FIELDS = [
  "code", "name", "vendor", "qty23", "qty24", "qty25", "qty26", "sales26", "stockQty", "unitCost", "stockValue",
  "salesCostMtd", "salesCost90", "brand", "collection", "itemGroup", "department", "itemClass", "gpPct", "cogs26",
  "purchaseQty26", "purchaseValue26", "purchaseQty25", "recentSalesEstimated",
] as const satisfies readonly (keyof Item)[];

/** The fields every item has (the ones lib/cover.ts Item does not mark optional). */
const REQUIRED_FIELDS = [
  "code", "name", "vendor", "qty23", "qty24", "qty25", "qty26", "sales26", "stockQty", "unitCost", "stockValue",
  "salesCostMtd", "salesCost90",
] as const satisfies readonly (keyof Item)[];

/** The most items one upload may hold (the real file has about 8,500). */
export const MAX_ITEMS = 100_000;

const isCell = (v: unknown) => v === null || typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
const finiteOr = (v: unknown, fallback: number | null) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

/** Keeps only well-formed brand × month rows (month 1–12, numbers), or null when there are none. */
function cleanBrandMonths(raw: unknown): BrandMonths | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: BrandMonths = {};
  for (const [brand, months] of Object.entries(raw)) {
    if (!Array.isArray(months)) continue;
    const kept = months
      .filter((m): m is Record<string, unknown> => !!m && typeof m === "object")
      .filter((m) => Number.isInteger(m.month) && (m.month as number) >= 1 && (m.month as number) <= 12)
      .map((m) => ({
        month: m.month as number,
        value: finiteOr(m.value, 0)!,
        qty: finiteOr(m.qty, 0)!,
        gp: finiteOr(m.gp, null),
        asp: finiteOr(m.asp, null),
      }));
    if (kept.length) out[brand] = kept;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Checks an upload sent to the server and builds the store copy from it there,
 * so costs can never reach a store even if a browser sent them (review of PR #42).
 * Returns the reason when the upload is refused.
 */
/** What the commercial team's saved file holds (kind "full"): the items, brand months and the store figures. */
export type FullData = {
  items: PackedItems;
  brandMonths: BrandMonths | null;
  stores: Store[];
  storeBrandQty: StoreBrandQty | null;
  storeMonths: StoreMonths | null;
};

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Store → brand → units, keeping only numbers. */
function cleanStoreBrandQty(raw: unknown): StoreBrandQty | null {
  if (!isRecord(raw)) return null;
  const out: StoreBrandQty = {};
  for (const [code, brands] of Object.entries(raw)) {
    if (!isRecord(brands)) continue;
    const kept = Object.fromEntries(Object.entries(brands).filter(([, v]) => finite(v))) as Record<string, number>;
    if (Object.keys(kept).length) out[code] = kept;
  }
  return Object.keys(out).length ? out : null;
}

/** Store → 12 monthly units, keeping only well-formed rows. */
function cleanStoreMonths(raw: unknown): StoreMonths | null {
  if (!isRecord(raw)) return null;
  const out: StoreMonths = {};
  for (const [code, months] of Object.entries(raw)) {
    if (Array.isArray(months) && months.length === 12 && months.every(finite)) out[code] = months as number[];
  }
  return Object.keys(out).length ? out : null;
}

export function checkUpload(
  full: unknown,
  stores: unknown,
): { full: FullData; store: StoreCopy } | { error: string } {
  const f = full as { items?: { fields?: unknown; rows?: unknown }; brandMonths?: unknown; storeBrandQty?: unknown; storeMonths?: unknown } | null;
  const fields = f?.items?.fields;
  const rows = f?.items?.rows;
  if (!Array.isArray(fields) || !Array.isArray(rows)) return { error: "The upload has no items." };
  const known = new Set<string>(ITEM_FIELDS);
  if (!fields.every((x) => typeof x === "string" && known.has(x)) || new Set(fields).size !== fields.length) {
    return { error: "The upload has unknown or repeated columns." };
  }
  const missing = REQUIRED_FIELDS.filter((f) => !fields.includes(f));
  if (missing.length) return { error: `The upload is missing columns: ${missing.join(", ")}.` };
  if (rows.length === 0) return { error: "The upload has no items: the saved data was kept." };
  if (rows.length > MAX_ITEMS) return { error: `The upload has more than ${MAX_ITEMS.toLocaleString()} items.` };
  const codeAt = fields.indexOf("code");
  const numberAt = REQUIRED_FIELDS.filter((f) => f !== "code" && f !== "name" && f !== "vendor").map((f) => fields.indexOf(f));
  for (const r of rows) {
    if (!Array.isArray(r) || r.length !== fields.length || !r.every(isCell)) return { error: "The upload has a broken row." };
    if (typeof r[codeAt] !== "string" && typeof r[codeAt] !== "number") return { error: "An item has no code." };
    for (const at of numberAt) if (typeof r[at] !== "number") return { error: "An item has a missing or non-numeric quantity, sales or cost." };
  }
  if (!Array.isArray(stores)) return { error: "The upload has no store list." };
  const seen = new Set<string>();
  const cleanStores: Store[] = [];
  // The commercial copy also keeps each store's sales and stock share.
  const fullStores: Store[] = [];
  for (const s of stores) {
    if (!s || typeof s !== "object") continue;
    const r = s as Record<string, unknown>;
    if (typeof r.code !== "string" && typeof r.code !== "number") continue;
    const code = String(r.code).trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
    cleanStores.push({ code, name: text(r.name), segment: text(r.segment) });
    const withFigures: Store = { code, name: text(r.name), segment: text(r.segment) };
    if (finite(r.sales26)) withFigures.sales26 = r.sales26;
    if (finite(r.stockShare) && r.stockShare >= 0) withFigures.stockShare = r.stockShare;
    fullStores.push(withFigures);
  }
  const packed = { fields: fields as string[], rows: rows as unknown[][] };
  return {
    full: {
      items: packed,
      brandMonths: cleanBrandMonths(f?.brandMonths),
      stores: fullStores,
      storeBrandQty: cleanStoreBrandQty(f?.storeBrandQty),
      storeMonths: cleanStoreMonths(f?.storeMonths),
    },
    store: makeStoreCopy(unpackItems(packed), cleanStores),
  };
}

/** The key under which every other store's units are added up in a store's view. */
const OTHER_STORES = "(other stores)";

/** The settings a store's suggestions need, and nothing else. */
export type StorePlanning = Pick<AppSettings, "growthPct" | "holyDates" | "dataDate">;

/** What one store login gets: quantities only, and no other store's figures. */
export type StoreView = {
  items: PackedItems;
  brandMonths: BrandMonths | null;
  stores: Store[];
  storeBrandQty: StoreBrandQty | null;
  /** The warehouses' share of all stock, worked out from the full store list. */
  whShare: number | null;
  planning: StorePlanning;
};

/**
 * Builds a store's view from the commercial file, so its suggestions come out
 * the same as the commercial team's. Costs, values, GP and prices are left
 * out, and the other stores' units are added up into one figure per brand.
 */
export function makeStoreView(
  full: Pick<FullData, "items"> & Partial<FullData>,
  storeCode: string,
  settings: AppSettings,
): StoreView {
  const stores = full.stores ?? [];
  const own = stores.filter((s) => s.code === storeCode).map(({ code, name, segment }) => ({ code, name, segment }));
  let storeBrandQty: StoreBrandQty | null = null;
  if (full.storeBrandQty) {
    const others: Record<string, number> = {};
    for (const [code, brands] of Object.entries(full.storeBrandQty)) {
      if (code === storeCode) continue;
      for (const [b, q] of Object.entries(brands)) if (q > 0) others[b] = (others[b] ?? 0) + q;
    }
    storeBrandQty = { [storeCode]: full.storeBrandQty[storeCode] ?? {}, [OTHER_STORES]: others };
  }
  const brandMonths =
    full.brandMonths &&
    Object.fromEntries(
      Object.entries(full.brandMonths).map(([b, ms]) => [b, ms.map((m) => ({ month: m.month, qty: m.qty, value: 0, gp: null, asp: null }))]),
    );
  return {
    ...makeStoreCopy(unpackItems(full.items), own),
    brandMonths: brandMonths ?? null,
    storeBrandQty,
    whShare: warehouseShare(stores),
    planning: { growthPct: settings.growthPct, holyDates: settings.holyDates, dataDate: settings.dataDate },
  };
}
