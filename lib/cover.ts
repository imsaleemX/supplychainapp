// Stock cover rules for the commercial dashboard.
//
// Spot cover    = stock value at cost ÷ this month's sales cost per week
// Forward cover = stock value at cost ÷ average weekly sales cost over the last 90 days
//
// The Excel column "Average Sales Cost 90 Days" is the TOTAL sales cost of the
// last 90 days, so one month = that ÷ 3 and one week = that ÷ (90 / 7).

export type Item = {
  code: string;
  name: string;
  vendor: string;
  qty23: number;
  qty24: number;
  qty25: number;
  /** Units sold so far in 2026 (year to date). */
  qty26: number;
  sales26: number;
  stockQty: number;
  unitCost: number;
  stockValue: number;
  salesCostMtd: number;
  salesCost90: number;
  // ---- Columns of the multi-brand export (issue #34); missing in older files. ----
  brand?: string;
  /** Collection (the "VPN" column). "-" or empty when the item has none. */
  collection?: string;
  itemGroup?: string;
  department?: string;
  itemClass?: string;
  /** Gross profit % in 2026 (0.68 = 68%), incl. vendor funding. */
  gpPct?: number;
  /** Cost of the units sold in 2026 so far. */
  cogs26?: number;
  purchaseQty26?: number;
  purchaseValue26?: number;
  purchaseQty25?: number;
  /**
   * True when the file has no "90 days" / "MTD" sales columns: those two are
   * then estimated from the 2026 cost of sales and the brand's month pattern
   * (lib/recent-sales.ts) before the item is used.
   */
  recentSalesEstimated?: boolean;
};

export type Settings = {
  /** Minimum stock cover in weeks. Below this an item must be replenished fast. */
  minCoverWeeks: number;
  /** Weeks from PI to warehouse (PI 1–2 + production 8–10 + transit 4–6 + port 1). */
  leadTimeWeeks: number;
  /** How many days of sales the "Sales Cost MTD" column holds. */
  mtdDays: number;
  /** Above this cover (weeks) an item is overstocked. */
  overstockWeeks: number;
};

export const DEFAULT_SETTINGS: Settings = {
  minCoverWeeks: 10,
  leadTimeWeeks: 19,
  mtdDays: 7,
  overstockWeeks: 52,
};

export type Status =
  | "Out of stock"
  | "Replenish fast"
  | "Order now"
  | "Healthy"
  | "Overstock"
  | "Liquidate"
  | "No activity";

export const STATUS_ORDER: Status[] = [
  "Out of stock",
  "Replenish fast",
  "Order now",
  "Healthy",
  "Overstock",
  "Liquidate",
  "No activity",
];

export const STATUS_HELP: Record<Status, string> = {
  "Out of stock": "Selling, but no stock left",
  "Replenish fast": "Selling, cover below the minimum",
  "Order now": "Cover is shorter than the lead time",
  Healthy: "Cover between lead time and overstock",
  Overstock: "More cover than the overstock limit",
  Liquidate: "Stock on hand, no sales in 90 days",
  "No activity": "No stock and no sales",
};

export type Analysed = Item & {
  weeklySales: number;
  monthlySales: number;
  forwardCover: number | null;
  spotCover: number | null;
  status: Status;
};

const WEEKS_IN_90_DAYS = 90 / 7;

export function analyse(item: Item, s: Settings): Analysed {
  const weeklySales = item.salesCost90 / WEEKS_IN_90_DAYS;
  const monthlySales = item.salesCost90 / 3;
  const stock = Math.max(item.stockValue, 0);
  const mtdWeekly = s.mtdDays > 0 ? (item.salesCostMtd / s.mtdDays) * 7 : 0;

  const forwardCover = weeklySales > 0 ? stock / weeklySales : null;
  const spotCover = mtdWeekly > 0 ? stock / mtdWeekly : null;

  let status: Status;
  if (weeklySales <= 0) {
    status = stock > 0 ? "Liquidate" : "No activity";
  } else if (stock <= 0 || item.stockQty <= 0) {
    status = "Out of stock";
  } else if (forwardCover! < s.minCoverWeeks) {
    status = "Replenish fast";
  } else if (forwardCover! < s.leadTimeWeeks) {
    status = "Order now";
  } else if (forwardCover! > s.overstockWeeks) {
    status = "Overstock";
  } else {
    status = "Healthy";
  }

  return { ...item, weeklySales, monthlySales, forwardCover, spotCover, status };
}

// ---------- Forecast & order engine (issue #1) ----------
//
// For every item: forecast next year's demand from the yearly trend, then work
// out how much to order and the last safe day to place the order.

export type PlanSettings = {
  /** Weeks from placing the order to goods in the warehouse, for this item's vendor. */
  leadTimeWeeks: number;
  /** Extra weeks of stock to keep as a buffer (the "minimum 10 weeks cover"). */
  safetyWeeks: number;
  /** Weeks of sales each order should add on top of lead time + safety. */
  orderCoverWeeks: number;
  /** The date the Excel export was taken ("data as of"). */
  dataDate: Date;
  /** 2027 growth set in Settings (0.1 = +10%; default 0). Only 2026 is used (owner, 11 Dec 2026). */
  growth?: number;
  /**
   * How much the brand sells a week over this order's window (lead + safety +
   * order cover) vs an average week, from its Ramadan / Hajj pattern
   * (lib/seasons.ts). Default 1 = no season shape.
   */
  seasonFactor?: number;
};

export const DEFAULT_PLAN_SETTINGS: Omit<PlanSettings, "dataDate"> = {
  leadTimeWeeks: 19,
  safetyWeeks: 10,
  orderCoverWeeks: 13,
};

/** Growth is kept between −50% and +100% so one odd year can't explode the forecast. */
export const MIN_GROWTH = -0.5;
export const MAX_GROWTH = 1;

export type Action = "Order now" | "Order by" | "Liquidate" | "No demand";

export type Plan = {
  /** 2026 units scaled up to a full year, because 2026 is not over yet. */
  annualised26: number;
  /** Growth used for 2027: the growth set in Settings (0.1 = +10%). */
  growth: number;
  /** Season factor for the order window (1 = an average week). */
  seasonFactor: number;
  /** Units expected to sell in 2027. */
  forecast27: number;
  /** Units expected to sell per week over the order window (average week × season factor). */
  weeklyDemand: number;
  /** Average selling price per unit in 2026 (Sales'26 ÷ Qty'26). */
  avgPrice: number;
  /** Stock quantity used in the maths (negative stock counts as 0). */
  stockQty: number;
  onOrderQty: number;
  /** How many weeks stock + on order will last. Null when there is no demand. */
  weeksLeft: number | null;
  /** Stock we want after ordering: weekly demand × (lead + safety + order cover). */
  targetQty: number;
  /** Units to order now. 0 when nothing is needed. */
  suggestedQty: number;
  /** suggestedQty × unit cost. */
  suggestedValue: number;
  /** Last safe day to place the order. Null when there is no demand. */
  lastOrderDate: Date | null;
  /** Weeks until the last order date (negative = late). Null when there is no demand. */
  weeksUntilOrder: number | null;
  /** Weeks we will be out of stock even if we order today. */
  weeksOutOfStock: number;
  /** Sales value lost during those weeks. */
  salesAtRisk: number;
  action: Action;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/** Day number in the year: 1 Jan = 1, 7 Dec 2026 = 341. */
export function dayOfYear(d: Date): number {
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round((day - start) / DAY_MS) + 1;
}

/** 2026 sales so far, scaled up to a full year: Qty'26 ÷ (days elapsed ÷ 365). */
export function annualise(qtyYtd: number, dataDate: Date): number {
  const days = Math.min(dayOfYear(dataDate), 365);
  return qtyYtd * (365 / days);
}

/**
 * Growth used for next year's forecast: last year's growth, repeated
 * (owner's rule). Last year = the latest year (2026, scaled to a full year)
 * compared with the year before (2025). Example: 1,057 → 2,005 is +90%, so
 * 2027 = 2,005 × 1.9. Earlier years are shown on the chart but don't change it.
 * If either of the two years had no sales, growth is 0% (the item is new or
 * restarted, so there is no growth to repeat). Limited to −50%…+100%.
 */
export function yearlyGrowth(yearly: number[]): number {
  const last = yearly[yearly.length - 1];
  const previous = yearly[yearly.length - 2];
  if (!(last > 0) || !(previous > 0)) return 0;
  return Math.min(MAX_GROWTH, Math.max(MIN_GROWTH, last / previous - 1));
}

/** Each year's change against the year before (null when the year before had no sales). */
export function yearOnYear(yearly: number[]): (number | null)[] {
  return yearly.map((q, i) => (i > 0 && yearly[i - 1] > 0 ? q / yearly[i - 1] - 1 : null));
}

/** An open order's cover in weeks, arriving `etaWeeks` from now (null = already here). */
export type ArrivalWeeks = { weeks: number; etaWeeks: number | null };

/**
 * Weeks out of stock before a new order placed today could arrive (lead time).
 * Stock on hand lasts `stockWeeks`. Each open order adds its weeks of cover,
 * but only from its own arrival: sales lost before an order arrives can't be
 * saved by ordering again. Walks through the arrivals in date order and adds
 * up every gap before the lead time.
 */
export function weeksOutOfStockBefore(leadTimeWeeks: number, stockWeeks: number, arrivals: ArrivalWeeks[] = []): number {
  const sorted = arrivals
    .filter((a) => a.weeks > 0)
    .map((a) => ({ weeks: a.weeks, at: Math.max(0, a.etaWeeks ?? 0) }))
    .sort((a, b) => a.at - b.at);
  let coveredUntil = Math.max(0, stockWeeks); // when the shelf would be empty
  let lost = 0;
  for (const a of sorted) {
    if (a.at >= leadTimeWeeks) break; // arrives after a new order would anyway
    if (a.at > coveredUntil) {
      lost += a.at - coveredUntil; // empty shelf while waiting for this order
      coveredUntil = a.at;
    }
    coveredUntil += a.weeks;
  }
  return lost + Math.max(0, leadTimeWeeks - coveredUntil);
}

/**
 * Forecast and order plan for one item. `onOrderQty` is stock already coming;
 * `arrivals` says when each open order lands (used for sales at risk only).
 */
export function plan(
  item: Item,
  s: PlanSettings,
  onOrderQty = 0,
  arrivals: { qty: number; eta: Date }[] = [],
): Plan {
  const annualised26 = annualise(item.qty26, s.dataDate);
  // Next year = this year's full-year pace × (1 + the growth set in Settings).
  // Older years are not used: the market changes fast (owner, 11 Dec 2026).
  const growth = Math.min(MAX_GROWTH, Math.max(MIN_GROWTH, s.growth ?? 0));
  const forecast27 = annualised26 * (1 + growth);
  // A week in the order's window: an average week, shaped by Ramadan / Hajj.
  const seasonFactor = s.seasonFactor !== undefined && Number.isFinite(s.seasonFactor) && s.seasonFactor >= 0 ? s.seasonFactor : 1;
  const weeklyDemand = (forecast27 / 52) * seasonFactor;
  const avgPrice = item.qty26 > 0 ? item.sales26 / item.qty26 : 0;
  const stockQty = Math.max(item.stockQty, 0);
  const onOrder = Math.max(onOrderQty, 0);

  const base = {
    annualised26,
    growth,
    seasonFactor,
    forecast27,
    weeklyDemand,
    avgPrice,
    stockQty,
    onOrderQty: onOrder,
  };

  // Stock on hand but nothing sold in the last 90 days: sell it off, don't reorder.
  if (stockQty > 0 && item.salesCost90 <= 0) {
    return { ...base, ...noOrder(), action: "Liquidate" };
  }
  if (weeklyDemand <= 0) {
    return { ...base, ...noOrder(), action: "No demand" };
  }

  // How long the stock we have (plus what is already coming) will last.
  const weeksLeft = (stockQty + onOrder) / weeklyDemand;
  // Order up to: lead time + safety buffer + the weeks one order should cover.
  const targetQty = weeklyDemand * (s.leadTimeWeeks + s.safetyWeeks + s.orderCoverWeeks);
  const suggestedQty = Math.max(0, Math.ceil(targetQty - stockQty - onOrder - 1e-9));
  // Order must be placed while there are still (lead time + safety) weeks of stock left.
  const weeksUntilOrder = weeksLeft - s.leadTimeWeeks - s.safetyWeeks;
  const lastOrderDate = new Date(s.dataDate.getTime() + weeksUntilOrder * WEEK_MS);
  // Even if we order today, goods arrive after the lead time: any gap is lost sales.
  // An open order only helps from its ETA (issue #8).
  // Without arrival dates, stock on order is counted as if it were here already.
  const coming: ArrivalWeeks[] = arrivals.length
    ? arrivals.map((a) => ({ weeks: a.qty / weeklyDemand, etaWeeks: (a.eta.getTime() - s.dataDate.getTime()) / WEEK_MS }))
    : [{ weeks: onOrder / weeklyDemand, etaWeeks: null }];
  const weeksOutOfStock = weeksOutOfStockBefore(s.leadTimeWeeks, stockQty / weeklyDemand, coming);
  const salesAtRisk = weeksOutOfStock * weeklyDemand * avgPrice;

  return {
    ...base,
    weeksLeft,
    targetQty,
    suggestedQty,
    suggestedValue: suggestedQty * item.unitCost,
    lastOrderDate,
    weeksUntilOrder,
    weeksOutOfStock,
    salesAtRisk,
    action: weeksUntilOrder <= 0 ? "Order now" : "Order by",
  };
}

/**
 * Sell-through for 2026 (owner's formula): units sold in 2026 ÷ (units sold in
 * 2026 + units in stock). 0.8 = 80% of the units available this year were
 * sold. Negative stock counts as 0. Null when there was nothing to sell.
 */
export function sellThrough(item: Item): number | null {
  const sold = Math.max(item.qty26, 0);
  const available = sold + Math.max(item.stockQty, 0);
  return available > 0 ? sold / available : null;
}

/**
 * An item with nothing to manage: no stock (zero or negative) and no sales in
 * 2026, neither this year nor in the last 90 days. Hidden from the dashboard
 * (owner's request). It still counts for matching open orders to items.
 */
export function isEmptyItem(item: Item): boolean {
  return item.stockQty <= 0 && item.qty26 <= 0 && item.salesCost90 <= 0 && item.salesCostMtd <= 0;
}

/**
 * Spot and forward cover in weeks, for the item panel (issue #5).
 * Spot cover    = stock value ÷ this month's sales cost per week. "Sales Cost MTD"
 *                 covers day 1 of the month up to the data date.
 * Forward cover = stock value ÷ (90-day sales cost ÷ 12.86 weeks).
 * Null when there were no sales in that period. Negative stock counts as 0.
 */
export function covers(item: Item, dataDate: Date): { spot: number | null; forward: number | null } {
  const stock = Math.max(item.stockValue, 0);
  const mtdDays = dataDate.getUTCDate();
  const mtdWeekly = (item.salesCostMtd / mtdDays) * 7;
  const weekly90 = item.salesCost90 / WEEKS_IN_90_DAYS;
  return {
    spot: mtdWeekly > 0 ? stock / mtdWeekly : null,
    forward: weekly90 > 0 ? stock / weekly90 : null,
  };
}

function noOrder() {
  return {
    weeksLeft: null,
    targetQty: 0,
    suggestedQty: 0,
    suggestedValue: 0,
    lastOrderDate: null,
    weeksUntilOrder: null,
    weeksOutOfStock: 0,
    salesAtRisk: 0,
  };
}

// ---------- Reading the Excel sheet ----------

const norm = (s: unknown) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

// Possible header names for each field (compared without spaces/punctuation).
type Column = Exclude<keyof Item, "recentSalesEstimated">;
const HEADERS: Record<Column, string[]> = {
  code: ["itemcode", "code", "sku"],
  name: ["item", "itemname", "description"],
  vendor: ["vendor", "supplier"],
  qty23: ["qty23"],
  qty24: ["qty24"],
  qty25: ["qty25"],
  qty26: ["qty26", "qtyytd", "qty26ytd"],
  sales26: ["sales26", "salesytd", "sales26ytd"],
  stockQty: ["stkqty", "stockqty"],
  unitCost: ["unitcost"],
  stockValue: ["stockvalue", "stkvalue"],
  salesCostMtd: ["salescostmtd"],
  salesCost90: ["averagesalescost90days", "avgsalescost90days", "salescost90days"],
  brand: ["brand"],
  collection: ["vpn", "collection", "collectionname"],
  itemGroup: ["itemgroup"],
  department: ["itemdepartment", "department"],
  itemClass: ["itemclass", "class"],
  gpPct: ["totgpgpvfp", "gp", "gpvfp", "totgp"],
  cogs26: ["cogs26", "cogs"],
  purchaseQty26: ["purchaseqty26"],
  purchaseValue26: ["purchasevalue26"],
  purchaseQty25: ["purchase25", "purchaseqty25"],
};

const TEXT_COLUMNS = new Set<Column>(["code", "name", "vendor", "brand", "collection", "itemGroup", "department", "itemClass"]);

const toNum = (v: unknown) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const n = parseFloat(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/** True when this sheet has the item columns (a header row with "Stock Value"). */
export function isItemSheet(rows: unknown[][]): boolean {
  return rows.some((r) => r.some((c) => norm(c) === "stockvalue"));
}

/**
 * Turns the raw rows of the sheet (first row = headers) into items. Reads the
 * single-vendor export (with "90 days" and "MTD" sales cost) and the
 * multi-brand export (brand, VPN, item group …, COGS 26 instead of those two).
 */
export function rowsToItems(rows: unknown[][]): Item[] {
  const headerIndex = rows.findIndex((r) =>
    r.some((c) => norm(c) === "stockvalue"),
  );
  if (headerIndex < 0) {
    throw new Error('Could not find a header row with a "Stock Value" column.');
  }
  const header = rows[headerIndex].map(norm);
  const col = {} as Record<Column, number>;
  for (const key of Object.keys(HEADERS) as Column[]) {
    col[key] = header.findIndex((h) => HEADERS[key].includes(h));
  }
  const missing: string[] = [];
  if (col.name < 0) missing.push("Item");
  // Recent sales: either the 90-day column, or 2026 sales to estimate it from.
  const estimated = col.salesCost90 < 0;
  if (estimated && col.cogs26 < 0 && col.qty26 < 0) missing.push("Average Sales Cost 90 Days (or COGS 26)");
  if (missing.length) {
    throw new Error(`Missing columns: ${missing.join(", ")}`);
  }
  const get = (r: unknown[], k: Column) => (col[k] >= 0 ? r[col[k]] : undefined);
  const text = (r: unknown[], k: Column) => String(get(r, k) ?? "").replace(/\u00a0/g, " ").trim();

  return rows
    .slice(headerIndex + 1)
    .filter((r) => r.some((c) => c !== null && c !== undefined && c !== ""))
    .map((r) => {
      const item: Item = {
        code: String(get(r, "code") ?? "").trim(),
        name: text(r, "name"),
        vendor: text(r, "vendor") || "Unknown",
        qty23: toNum(get(r, "qty23")),
        qty24: toNum(get(r, "qty24")),
        qty25: toNum(get(r, "qty25")),
        qty26: toNum(get(r, "qty26")),
        sales26: toNum(get(r, "sales26")),
        stockQty: toNum(get(r, "stockQty")),
        unitCost: toNum(get(r, "unitCost")),
        stockValue: toNum(get(r, "stockValue")),
        salesCostMtd: toNum(get(r, "salesCostMtd")),
        salesCost90: toNum(get(r, "salesCost90")),
      };
      // Unit cost missing ("-"): stock value ÷ stock qty.
      if (item.unitCost <= 0 && item.stockQty > 0 && item.stockValue > 0) item.unitCost = item.stockValue / item.stockQty;
      for (const k of Object.keys(HEADERS) as Column[]) {
        if (col[k] < 0 || k in item) continue;
        if (TEXT_COLUMNS.has(k)) (item as Record<string, unknown>)[k] = text(r, k);
        else (item as Record<string, unknown>)[k] = toNum(get(r, k));
      }
      if (estimated) item.recentSalesEstimated = true;
      return item;
    });
}
