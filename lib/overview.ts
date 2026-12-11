// Commercial overview (issue #35): brands by month, brand history and stores.
// Pure functions, so they can be tested; the page is app/overview/page.tsx.
// The 2027 plan around Ramadan and Hajj is in lib/seasons.ts.
//
// The data date's month is partial (e.g. 1–10 Dec) and is scaled up to a
// full month, marked as an estimate.

import { annualise, MAX_GROWTH, MIN_GROWTH, type Item } from "./cover.ts";
import type { BrandMonths } from "./recent-sales.ts";
import type { Store, StoreBrandQty, StoreMonths } from "./stores.ts";

export const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A 2027 month more than this × the brand's average month is shown as a busy month. */
export const PEAK_RATIO = 1.2;

/**
 * 2026 months as full months: the data date's month is scaled up from the
 * days so far to the whole month (estimated); later months are not known yet
 * (null).
 */
export function fullMonths(values: number[], dataDate: Date): { values: (number | null)[]; estimated: boolean[] } {
  const month = dataDate.getUTCMonth();
  const day = dataDate.getUTCDate();
  const daysInMonth = new Date(Date.UTC(dataDate.getUTCFullYear(), month + 1, 0)).getUTCDate();
  const out: (number | null)[] = [];
  const estimated: boolean[] = [];
  for (let m = 0; m < 12; m++) {
    const v = Math.max(values[m] ?? 0, 0);
    if (m < month) {
      out.push(v);
      estimated.push(false);
    } else if (m === month) {
      out.push(day < daysInMonth ? (v * daysInMonth) / day : v);
      estimated.push(day < daysInMonth);
    } else {
      out.push(null);
      estimated.push(false);
    }
  }
  return { values: out, estimated };
}

// ---------- brands by month ----------

export type Metric = "qty" | "value";
export type BrandMonthRow = {
  brand: string;
  /** Full months (the data date's month scaled up); null = not yet. */
  months: (number | null)[];
  estimated: boolean[];
  /** What was really sold in 2026 so far (not scaled). */
  ytd: number;
};

export function brandMonthTable(brandMonths: BrandMonths, metric: Metric, dataDate: Date): { rows: BrandMonthRow[]; totals: (number | null)[]; ytd: number } {
  const rows: BrandMonthRow[] = Object.entries(brandMonths).map(([brand, list]) => {
    const raw = Array(12).fill(0);
    for (const m of list) if (m.month >= 1 && m.month <= 12) raw[m.month - 1] = m[metric];
    const full = fullMonths(raw, dataDate);
    return { brand, months: full.values, estimated: full.estimated, ytd: raw.reduce((a, v) => a + Math.max(v, 0), 0) };
  });
  rows.sort((a, b) => b.ytd - a.ytd || a.brand.localeCompare(b.brand));
  const totals = Array.from({ length: 12 }, (_, m) => (rows.every((r) => r.months[m] === null) ? null : rows.reduce((a, r) => a + (r.months[m] ?? 0), 0)));
  return { rows, totals, ytd: rows.reduce((a, r) => a + r.ytd, 0) };
}

// ---------- brand history and 2027 forecast ----------

export type BrandHistory = {
  brand: string;
  y23: number;
  y24: number;
  y25: number;
  /** 2026 so far, and scaled to a full year. */
  ytd26: number;
  full26: number;
  /** 2027 forecast: 2026 full-year pace × (1 + the growth set in Settings). */
  forecast27: number;
  items: number;
};

/** Units per brand per year, from the item list. Same forecast rule as the rest of the app (2026 only × growth). */
export function brandHistory(items: Item[], dataDate: Date, growthSetting = 0): BrandHistory[] {
  const growth = Math.min(MAX_GROWTH, Math.max(MIN_GROWTH, growthSetting));
  const by = new Map<string, BrandHistory>();
  for (const i of items) {
    const brand = i.brand ?? "";
    if (!brand) continue;
    const h = by.get(brand) ?? { brand, y23: 0, y24: 0, y25: 0, ytd26: 0, full26: 0, forecast27: 0, items: 0 };
    const q = (n: number) => Math.max(n, 0);
    const annual = annualise(q(i.qty26), dataDate);
    h.y23 += q(i.qty23);
    h.y24 += q(i.qty24);
    h.y25 += q(i.qty25);
    h.ytd26 += q(i.qty26);
    h.full26 += annual;
    h.forecast27 += annual * (1 + growth);
    h.items += 1;
    by.set(brand, h);
  }
  return [...by.values()].sort((a, b) => b.full26 - a.full26 || a.brand.localeCompare(b.brand));
}

// ---------- which months of 2027 need more stock ----------
// The 2027 plan itself is built around Ramadan and Hajj in lib/seasons.ts.

/** Seasons smaller than this many extra units are left out of the order-by list (too small to plan for). */
export const MIN_PEAK_UNITS = 100;

/** Each brand's main vendor (most 2026 units), whose lead time is used for its order-by dates. */
export function mainVendors(items: Item[]): Record<string, string> {
  const units = new Map<string, Map<string, number>>();
  for (const i of items) {
    if (!i.brand) continue;
    const v = units.get(i.brand) ?? new Map<string, number>();
    v.set(i.vendor, (v.get(i.vendor) ?? 0) + Math.max(i.qty26, 0));
    units.set(i.brand, v);
  }
  return Object.fromEntries([...units].map(([b, v]) => [b, [...v].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0][0]]));
}

// ---------- stores ----------

export type StoreRow = {
  code: string;
  name: string;
  segment: string;
  /** 2026 units so far, all brands. */
  units: number;
  /** Full months (the data date's month scaled up); null = not yet, or no monthly figures. */
  months: (number | null)[];
  estimated: boolean[];
  /** False when the saved data has no monthly figures for this store (e.g. uploaded before they were kept). */
  hasMonths: boolean;
  /** Brand → 2026 units. */
  brands: Record<string, number>;
  /** 2026 sales value so far, from the store list. */
  sales26: number;
};

/** One row per store that has 2026 units, biggest first. */
export function storeRows(stores: Store[], qty: StoreBrandQty, months: StoreMonths | null, dataDate: Date): StoreRow[] {
  const rows: StoreRow[] = [];
  for (const s of stores) {
    const brands = qty[s.code];
    if (!brands) continue;
    const units = Object.values(brands).reduce((a, v) => a + Math.max(v, 0), 0);
    if (units <= 0) continue;
    const own = months?.[s.code];
    const full = own ? fullMonths(own, dataDate) : { values: Array<number | null>(12).fill(null), estimated: Array<boolean>(12).fill(false) };
    rows.push({ code: s.code, name: s.name, segment: s.segment, units, months: full.values, estimated: full.estimated, hasMonths: !!own, brands, sales26: s.sales26 ?? 0 });
  }
  return rows.sort((a, b) => b.units - a.units || a.name.localeCompare(b.name));
}

/** 2026 sales value and units by store type (unit segment), biggest first. */
export function segmentMix(stores: Store[], qty: StoreBrandQty | null): { segment: string; sales: number; units: number; stores: number }[] {
  const by = new Map<string, { segment: string; sales: number; units: number; stores: number }>();
  for (const s of stores) {
    const sales = Math.max(s.sales26 ?? 0, 0);
    const units = Object.values(qty?.[s.code] ?? {}).reduce((a, v) => a + Math.max(v, 0), 0);
    if (sales <= 0 && units <= 0) continue;
    const key = s.segment || "(no type)";
    const g = by.get(key) ?? { segment: key, sales: 0, units: 0, stores: 0 };
    g.sales += sales;
    g.units += units;
    g.stores += 1;
    by.set(key, g);
  }
  return [...by.values()].sort((a, b) => b.sales - a.sales || b.units - a.units);
}
