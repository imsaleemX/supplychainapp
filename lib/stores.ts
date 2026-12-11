// Stores (units) and the "store copy" of the data (issue #38).
// Pure functions, so they can be tested. The store copy is what store users
// may read: no costs, sales values, GP or vendor names.

import type { Item } from "./cover.ts";
import type { BrandMonths } from "./recent-sales.ts";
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
export function checkUpload(
  full: unknown,
  stores: unknown,
): { full: { items: PackedItems; brandMonths: BrandMonths | null }; store: StoreCopy } | { error: string } {
  const f = full as { items?: { fields?: unknown; rows?: unknown }; brandMonths?: unknown } | null;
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
  for (const s of stores) {
    if (!s || typeof s !== "object") continue;
    const r = s as Record<string, unknown>;
    if (typeof r.code !== "string" && typeof r.code !== "number") continue;
    const code = String(r.code).trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
    cleanStores.push({ code, name: text(r.name), segment: text(r.segment) });
  }
  const packed = { fields: fields as string[], rows: rows as unknown[][] };
  return {
    full: { items: packed, brandMonths: cleanBrandMonths(f?.brandMonths) },
    store: makeStoreCopy(unpackItems(packed), cleanStores),
  };
}
