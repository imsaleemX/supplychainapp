// Store requests for the commercial team (issue #40): every store's requested
// qty per item, next to the system suggestion, with excess highlighted.
// Pure functions, so they can be tested.
//
// The suggestion for each store comes from storeLines (lib/store-demand.ts),
// the same rule the store page uses, so both pages show the same numbers.
// Warehouse first: only what the warehouse can't cover reaches Commercial
// (splitRequest), so requested and suggested here are those parts.

import type { Item } from "./cover.ts";
import { excess, splitRequest, storeLines, type AllDemand } from "./store-demand.ts";
import { storeShares, type Store, type StoreBrandQty } from "./stores.ts";

/** One store's request for one item. */
export type StoreCell = {
  /** What the store needs, and the part the warehouse covers. */
  need: number;
  fromWarehouse: number;
  /** The part that goes to Commercial, and the suggestion minus the warehouse stock. */
  requested: number;
  suggested: number;
  note: string;
  /** Units above the suggestion when over the limit (see excess), else null. */
  over: number | null;
};

export type RequestRow = {
  code: string;
  name: string;
  brand: string;
  vendor: string;
  collection: string;
  /** Store code → its request (only stores that asked for this item). */
  cells: Record<string, StoreCell>;
  /** Added up over the stores that asked. */
  need: number;
  fromWarehouse: number;
  requested: number;
  suggested: number;
  over: number | null;
};

export type RequestStore = Store & { submittedAt: string | null; items: number };

export type Consolidated = {
  rows: RequestRow[];
  /** Stores with at least one request, in the order of the store list. */
  stores: RequestStore[];
  /** Requests for items no longer in the file, or from stores no longer listed. */
  unlisted: number;
  /** Store requests the warehouse covers in full (nothing to Commercial). */
  covered: number;
};

export type Options = {
  dataDate: Date;
  windowWeeks: number;
  whShare: number | null;
  growth: number;
  seasonFactor?: (brand: string | undefined, weeks: number) => number;
};

/** Every store's requests (qty above 0) added up per item, with the suggestion for each store. */
export function consolidate(items: Item[], stores: Store[], storeBrandQty: StoreBrandQty | null, demand: AllDemand, o: Options): Consolidated {
  const byCode = new Map(items.map((i) => [i.code, i]));
  const rows = new Map<string, RequestRow>();
  const asked: RequestStore[] = [];
  let unlisted = 0;
  let covered = 0;
  const listedStores = new Set(stores.map((s) => s.code));
  for (const [code, d] of Object.entries(demand)) {
    if (!listedStores.has(code)) unlisted += Object.values(d.requests).filter((r) => r.qty > 0).length;
  }

  for (const store of stores) {
    const d = demand[store.code];
    const wanted = Object.entries(d?.requests ?? {}).filter(([, r]) => r.qty > 0);
    if (!wanted.length) continue;
    const shares = storeBrandQty ? storeShares(storeBrandQty, store.code) : {};
    const requestedItems = wanted.map(([c]) => byCode.get(c)).filter((i): i is Item => !!i);
    const suggestion = new Map(
      storeLines(requestedItems, shares, o.dataDate, o.windowWeeks, o.whShare, o.growth, o.seasonFactor).map((l) => [l.code, l]),
    );
    let count = 0;
    for (const [c, r] of wanted) {
      const item = byCode.get(c);
      if (!item) {
        unlisted++;
        continue;
      }
      // A store can ask for an item the file gives it no suggestion for (a brand it did not sell): suggestion 0.
      const line = suggestion.get(c);
      const warehouseStock = line ? line.warehouseStock : o.whShare === null ? null : Math.round(Math.max(item.stockQty, 0) * o.whShare);
      const split = splitRequest(r.qty, line?.suggested ?? 0, warehouseStock);
      if (split.toCommercial <= 0) {
        covered++;
        continue;
      }
      count++;
      let row = rows.get(c);
      if (!row) {
        row = {
          code: c,
          name: item.name,
          brand: item.brand ?? "",
          vendor: item.vendor,
          collection: item.collection && item.collection !== "-" ? item.collection : "",
          cells: {},
          need: 0,
          fromWarehouse: 0,
          requested: 0,
          suggested: 0,
          over: null,
        };
        rows.set(c, row);
      }
      row.cells[store.code] = {
        need: split.need,
        fromWarehouse: split.fromWarehouse,
        requested: split.toCommercial,
        suggested: split.commercialSuggested,
        note: r.note,
        over: split.over,
      };
    }
    if (count) asked.push({ ...store, submittedAt: d?.submittedAt ?? null, items: count });
  }

  return { rows: [...rows.values()].map((r) => totalled(r, null)), stores: asked, unlisted, covered };
}

/** The row's totals over the given stores (null = all stores that asked). */
export function totalled(row: RequestRow, onlyStores: Set<string> | null): RequestRow {
  let need = 0;
  let fromWarehouse = 0;
  let requested = 0;
  let suggested = 0;
  for (const [store, c] of Object.entries(row.cells)) {
    if (onlyStores && !onlyStores.has(store)) continue;
    need += c.need;
    fromWarehouse += c.fromWarehouse;
    requested += c.requested;
    suggested += c.suggested;
  }
  return { ...row, need, fromWarehouse, requested, suggested, over: excess(requested, suggested) };
}

export type RequestFilters = {
  brand: string;
  vendor: string;
  /** Store code ("" = all). */
  store: string;
  /** Store segment ("" = all). */
  segment: string;
  /** Item name, code or collection. */
  search: string;
  /** Only rows with a request or total over the suggestion. */
  overOnly: boolean;
};

export const NO_REQUEST_FILTERS: RequestFilters = { brand: "", vendor: "", store: "", segment: "", search: "", overOnly: false };

/**
 * The stores and rows to show. A store or store-type filter keeps only those
 * stores' columns, and the totals are worked out over them.
 */
export function filterRequests(c: Consolidated, f: RequestFilters): { rows: RequestRow[]; stores: RequestStore[] } {
  const stores = c.stores.filter((s) => (!f.store || s.code === f.store) && (!f.segment || s.segment === f.segment));
  const keep = f.store || f.segment ? new Set(stores.map((s) => s.code)) : null;
  const q = f.search.trim().toLowerCase();
  const rows: RequestRow[] = [];
  for (const r of c.rows) {
    if (f.brand && r.brand !== f.brand) continue;
    if (f.vendor && r.vendor !== f.vendor) continue;
    if (q && !`${r.name} ${r.code} ${r.collection}`.toLowerCase().includes(q)) continue;
    const t = keep ? totalled(r, keep) : r;
    if (t.requested <= 0) continue;
    if (f.overOnly && t.over === null && !stores.some((s) => t.cells[s.code]?.over != null)) continue;
    rows.push(t);
  }
  return { rows: sortByCollection(rows), stores };
}

/** Items of one collection together (collections A→Z, then items without one), biggest request first within. */
export function sortByCollection(rows: RequestRow[]): RequestRow[] {
  return [...rows].sort((a, b) => {
    if (!a.collection !== !b.collection) return a.collection ? -1 : 1;
    return a.collection.localeCompare(b.collection) || b.requested - a.requested || a.name.localeCompare(b.name);
  });
}

const csvCell = (v: string | number) => {
  // Typed text starting with = + - @ would run as a formula in Excel: an apostrophe keeps it as text.
  const s = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** Item codes kept as text in Excel (else 16125175867917 shows as 1.61E+13 and leading zeros are lost). */
const codeCell = (code: string) => `"=""${code.replace(/"/g, "")}"""`;

/** The table as CSV (opens in Excel): one row per item, a to-Commercial and a reason column per store. */
export function requestsCsv(rows: RequestRow[], stores: RequestStore[]): string {
  const head = ["Brand", "Vendor", "Collection", "Item code", "Item", "Stores need", "From warehouse", "Suggested to Commercial", "To Commercial", "Over by"];
  for (const s of stores) head.push(`${s.code} ${s.name}`, `${s.code} reason`);
  const lines = [head.map(csvCell).join(",")];
  for (const r of rows) {
    const cells: (string | number)[] = [r.brand, r.vendor, r.collection, r.code, r.name, r.need, r.fromWarehouse, r.suggested, r.requested, r.over ?? ""];
    for (const s of stores) {
      const c = r.cells[s.code];
      cells.push(c ? c.requested : "", c?.note ?? "");
    }
    lines.push(cells.map((v, i) => (i === 3 ? codeCell(r.code) : csvCell(v))).join(","));
  }
  // The byte-order mark makes Excel read the file as UTF-8.
  return "﻿" + lines.join("\r\n");
}
