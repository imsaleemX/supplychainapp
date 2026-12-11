// Stores (units) and the "store copy" of the data (issue #38).
// Pure functions, so they can be tested. The store copy is what store users
// may read: no costs, sales values, GP or vendor names.

import type { Item } from "./cover.ts";
import { packItems, unpackItems, type PackedItems } from "./workbook.ts";

export type Store = { code: string; name: string; segment: string };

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
  if (name < 0) return null;
  const seen = new Set<string>();
  const stores: Store[] = [];
  for (const r of rows.slice(headerAt + 1)) {
    const c = String(r[code] ?? "").trim();
    if (!c || seen.has(c)) continue;
    seen.add(c);
    stores.push({ code: c, name: String(r[name] ?? "").trim(), segment: segment >= 0 ? String(r[segment] ?? "").trim() : "" });
  }
  return stores;
}

/** The item fields a store user may see. */
export const STORE_FIELDS = [
  "code",
  "name",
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

/**
 * Checks an upload sent to the server and builds the store copy from it there,
 * so costs can never reach a store even if a browser sent them (review of PR #42).
 * Returns null when the upload is not in the expected shape.
 */
export function checkUpload(full: unknown, stores: unknown): { full: { items: PackedItems; brandMonths: unknown }; store: StoreCopy } | null {
  const f = full as { items?: { fields?: unknown; rows?: unknown }; brandMonths?: unknown } | null;
  const fields = f?.items?.fields;
  const rows = f?.items?.rows;
  if (!Array.isArray(fields) || !fields.every((x) => typeof x === "string") || !Array.isArray(rows)) return null;
  if (!rows.every((r) => Array.isArray(r) && r.length === fields.length)) return null;
  if (!Array.isArray(stores)) return null;
  const cleanStores: Store[] = stores
    .filter((s): s is Record<string, unknown> => typeof s === "object" && s !== null)
    .map((s) => ({ code: String(s.code ?? "").trim(), name: String(s.name ?? "").trim(), segment: String(s.segment ?? "").trim() }))
    .filter((s) => s.code);
  const packed = { fields: fields as string[], rows: rows as unknown[][] };
  return {
    full: { items: packed, brandMonths: f?.brandMonths ?? null },
    store: makeStoreCopy(unpackItems(packed), cleanStores),
  };
}
