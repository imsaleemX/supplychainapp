// Reads an uploaded workbook (issue #34): the item sheet (the first sheet with
// a "Stock Value" column) and, when there is one, the brand × month sheet.
// Pure function, so it can be tested; the browser reading lives in lib/store.ts.

import { isItemSheet, rowsToItems, type Item } from "./cover.ts";
import { parseBrandMonths, type BrandMonths } from "./recent-sales.ts";
import { parseStoreBrandQty, parseStoreMonths, parseStores, type Store, type StoreBrandQty, type StoreMonths } from "./stores.ts";

export type Workbook = {
  items: Item[];
  brandMonths: BrandMonths | null;
  stores: Store[];
  /** 2026 units per store per brand, when the file has the monthly unit sheet. */
  storeBrandQty: StoreBrandQty | null;
  /** 2026 units per store per month, from the same sheet. */
  storeMonths: StoreMonths | null;
};

export function readWorkbook(sheets: { name: string; rows: unknown[][] }[]): Workbook {
  const itemSheet = sheets.find((s) => isItemSheet(s.rows));
  if (!itemSheet) throw new Error('Could not find a sheet with a "Stock Value" column.');
  let brandMonths: BrandMonths | null = null;
  for (const s of sheets) {
    if (s === itemSheet) continue;
    brandMonths = parseBrandMonths(s.rows);
    if (brandMonths) break;
  }
  let stores: Store[] = [];
  for (const s of sheets) {
    if (s === itemSheet) continue;
    const found = parseStores(s.rows);
    if (found) {
      stores = found;
      break;
    }
  }
  let storeBrandQty: StoreBrandQty | null = null;
  let storeMonths: StoreMonths | null = null;
  for (const s of sheets) {
    if (s === itemSheet) continue;
    storeBrandQty = parseStoreBrandQty(s.rows);
    if (storeBrandQty) {
      storeMonths = parseStoreMonths(s.rows);
      break;
    }
  }
  // Keep only real stores from the store list, so a stray column (a total, a
  // note) cannot be counted as a store and shrink every store's share.
  if (storeBrandQty && stores.length) {
    const known = new Set(stores.map((st) => st.code));
    const kept = Object.fromEntries(Object.entries(storeBrandQty).filter(([code]) => known.has(code)));
    storeBrandQty = Object.keys(kept).length ? kept : null;
    if (storeMonths) {
      const keptMonths = Object.fromEntries(Object.entries(storeMonths).filter(([code]) => known.has(code)));
      storeMonths = Object.keys(keptMonths).length ? keptMonths : null;
    }
  }
  return { items: rowsToItems(itemSheet.rows), brandMonths, stores, storeBrandQty, storeMonths };
}

/** The brands in the data, A→Z (items with no brand are left out). */
export function brandsOf(items: Item[]): string[] {
  return [...new Set(items.map((i) => i.brand ?? "").filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/**
 * Items in a compact form for saving in the browser: the field names once, then
 * one array of values per item. About half the size of plain JSON, so the
 * multi-brand file (≈8,500 items) still fits in the browser's storage.
 */
export type PackedItems = { fields: string[]; rows: unknown[][] };

export function packItems(items: Item[]): PackedItems {
  const fields = [...new Set(items.flatMap((i) => Object.keys(i)))];
  return { fields, rows: items.map((i) => fields.map((f) => (i as Record<string, unknown>)[f] ?? null)) };
}

export function unpackItems(saved: unknown): Item[] {
  if (Array.isArray(saved)) return saved as Item[]; // saved by an older version
  const p = saved as PackedItems;
  return p.rows.map((row) => {
    const item: Record<string, unknown> = {};
    p.fields.forEach((f, i) => {
      if (row[i] !== null && row[i] !== undefined) item[f] = row[i];
    });
    return item as Item;
  });
}
