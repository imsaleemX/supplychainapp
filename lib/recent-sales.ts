// Brand month pattern and recent sales (issue #34).
//
// The multi-brand export has 2026 sales per item for the whole year so far,
// but not the "last 90 days" and "this month" sales cost the planning engine
// uses. Those two are estimated per item from:
//   - the item's cost of sales in 2026 (COGS 26; else qty × unit cost), and
//   - its brand's sales per month in 2026 (the "Brand Wise Monthly Sales" sheet):
//     the share of the brand's 2026 units sold in the last 90 days / this month.
// Without a month pattern for the brand, sales are assumed even over the year.
// Pure functions only, so they can be tested.

import { dayOfYear, type Item } from "./cover.ts";

export type BrandMonth = {
  /** 1 = January … 12 = December. */
  month: number;
  /** Sales value. */
  value: number;
  /** Units sold. */
  qty: number;
  /** Gross profit % (0.7 = 70%), or null when not given. */
  gp: number | null;
  /** Average selling price, or null when not given. */
  asp: number | null;
};

/** Brand → its 2026 months. */
export type BrandMonths = Record<string, BrandMonth[]>;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const norm = (s: unknown) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
const num = (v: unknown) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const n = parseFloat(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const numOrNull = (v: unknown) => (num(v) === 0 && !(typeof v === "number") ? null : num(v));

/**
 * Reads a brand × month sheet laid out as:
 *   row: metric per column ("Sales Value 2026" / "2026", "QTY'26", "GP'26", "ASP'26")
 *   row: "Brand" | brand names …
 *   row: "Month" | …
 *   rows: "Jan" … "Dec" | numbers
 * Returns null when the sheet is not laid out like that (or is per store).
 */
export function parseBrandMonths(rows: unknown[][]): BrandMonths | null {
  if (rows.some((r) => norm(r[0]) === "unitcode")) return null;
  const brandRow = rows.findIndex((r) => norm(r[0]) === "brand");
  if (brandRow < 1 || norm(rows[brandRow + 1]?.[0]) !== "month") return null;
  const metricRow = rows[brandRow - 1];
  const brands = rows[brandRow];

  // A metric label applies to its own column and the columns after it until the next label.
  type Metric = "value" | "qty" | "gp" | "asp";
  const metricOf = (label: string): Metric =>
    label.includes("qty") ? "qty" : label.startsWith("gp") ? "gp" : label.includes("asp") || label.includes("averagesalesprice") ? "asp" : "value";
  const result: BrandMonths = {};
  let metric: Metric = "value";
  let lastLabel = "";
  for (let c = 1; c < brands.length; c++) {
    const label = norm(metricRow[c]);
    if (label && label !== lastLabel) {
      metric = metricOf(label);
      lastLabel = label;
    }
    const brand = String(brands[c] ?? "").trim();
    if (!brand) continue;
    for (const r of rows.slice(brandRow + 2)) {
      const month = MONTHS.indexOf(norm(r[0]).slice(0, 3)) + 1;
      if (month < 1) continue;
      const list = (result[brand] ??= []);
      let m = list.find((x) => x.month === month);
      if (!m) {
        m = { month, value: 0, qty: 0, gp: null, asp: null };
        list.push(m);
      }
      if (metric === "value" || metric === "qty") m[metric] = num(r[c]);
      else m[metric] = numOrNull(r[c]);
    }
  }
  for (const list of Object.values(result)) list.sort((a, b) => a.month - b.month);
  return Object.keys(result).length ? result : null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Share of the brand's 2026 units (up to the data date) sold between two days
 * of the year (inclusive). Each month's units are spread evenly over its days;
 * the data date's month only over the days up to the data date.
 */
function shareBetween(months: BrandMonth[] | undefined, dataDate: Date, fromDay: number, toDay: number): number {
  const year = dataDate.getUTCFullYear();
  const today = dayOfYear(dataDate);
  const from = Math.max(1, fromDay);
  const to = Math.min(today, toDay);
  if (to < from) return 0;
  const perDay = new Array<number>(today + 1).fill(0);
  let total = 0;
  if (months && months.some((m) => m.qty > 0)) {
    for (const m of months) {
      const start = dayOfYear(new Date(Date.UTC(year, m.month - 1, 1)));
      if (start > today) continue;
      const monthEnd = dayOfYear(new Date(Date.UTC(year, m.month, 1) - DAY_MS));
      const end = Math.min(monthEnd, today);
      const qty = Math.max(m.qty, 0);
      for (let d = start; d <= end; d++) perDay[d] = qty / (end - start + 1);
      total += qty;
    }
  }
  if (total <= 0) return (to - from + 1) / today; // no pattern: even over the year
  let part = 0;
  for (let d = from; d <= to; d++) part += perDay[d];
  return part / total;
}

/**
 * Fills in "Average Sales Cost 90 Days" and "Sales Cost MTD" for items read
 * from the multi-brand export (recentSalesEstimated). Other items are returned
 * unchanged.
 */
export function withRecentSales(items: Item[], brandMonths: BrandMonths | null, dataDate: Date): Item[] {
  const today = dayOfYear(dataDate);
  const monthStart = dayOfYear(new Date(Date.UTC(dataDate.getUTCFullYear(), dataDate.getUTCMonth(), 1)));
  const shares = new Map<string, { s90: number; mtd: number }>();
  const sharesFor = (brand: string) => {
    let s = shares.get(brand);
    if (!s) {
      const months = brandMonths?.[brand];
      s = {
        s90: shareBetween(months, dataDate, today - 89, today),
        mtd: shareBetween(months, dataDate, monthStart, today),
      };
      shares.set(brand, s);
    }
    return s;
  };
  return items.map((item) => {
    if (!item.recentSalesEstimated) return item;
    const cost26 = item.cogs26 && item.cogs26 > 0 ? item.cogs26 : Math.max(item.qty26, 0) * item.unitCost;
    const s = sharesFor(item.brand ?? "");
    return { ...item, salesCost90: cost26 * s.s90, salesCostMtd: cost26 * s.mtd };
  });
}
