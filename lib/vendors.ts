// Vendor summary for the manager home (issue #3): runs the forecast & order
// engine for every item and adds the results up per vendor.

import { isEmptyItem, plan, type Item, type Plan } from "./cover.ts";
import { matchOpenOrders, type OnOrder, type Order } from "./orders.ts";
import { otbFor, type Otb } from "./otb.ts";
import type { BrandMonths } from "./recent-sales.ts";
import { seasonFactors } from "./seasons.ts";
import { isoToDate, leadTimeFor, orderWindowWeeks, planSettingsFor, type AppSettings, type Country } from "./settings.ts";

/**
 * red = has items to order now, amber = something to order within the next
 * "order cover" weeks (the same cut-off as the "Order by" rows), grey = ok.
 */
export type Health = "urgent" | "soon" | "ok";

export type PlannedItem = {
  /**
   * Unique id for the row within its vendor: item code + name, plus a counter
   * when the same code and name appear twice (or the file has no Item Code column).
   */
  key: string;
  item: Item;
  plan: Plan;
  /** Quantity on open orders and the earliest expected arrival, if any (issue #8). */
  onOrder?: { qty: number; eta: string };
  /** Open-to-buy and markdown for the OTB period (see lib/otb.ts). */
  otb: Otb;
};

export type VendorSummary = {
  name: string;
  country: Country | null;
  leadTimeWeeks: number;
  items: PlannedItem[];
  /** Items past their last order date ("Order now"). */
  urgent: number;
  /** Items whose last order date is within the next "order cover" weeks. */
  soon: number;
  /** Items with no stock that are still selling. */
  outOfStock: number;
  salesAtRisk: number;
  /** Suggested order value at cost, for the "Order now" items. */
  orderValue: number;
  /** Open to buy at cost: the sum over items that still need buying (OTB > 0). */
  otbCost: number;
  /** Units to put on markdown (excess stock), and what that markdown gives away. */
  markdownQty: number;
  markdownCost: number;
  health: Health;
};

export type Totals = {
  salesAtRisk: number;
  outOfStock: number;
  orderNow: number;
  orderValue: number;
  otbCost: number;
  markdownQty: number;
  markdownCost: number;
};

/** Out of stock and still selling: nothing on hand, but there is demand. */
export const isOutOfStock = (p: Plan) =>
  p.stockQty <= 0 && (p.action === "Order now" || p.action === "Order by");

const isSoon = (p: Plan, withinWeeks: number) =>
  p.action === "Order by" && p.weeksUntilOrder !== null && p.weeksUntilOrder <= withinWeeks;

// ---------- Item ranking on the vendor page (issue #4) ----------

/**
 * Items whose last order date is further away than this many weeks are "ok".
 * The vendor page passes the order cover setting (default 13 weeks), so the
 * cut-off follows Settings.
 */
export const DEFAULT_OK_AFTER_WEEKS = 13;

/** Fast sellers = the top 20% of a vendor's items by weekly demand. */
export const FAST_SELLER_SHARE = 0.2;

/** The row groups, in the order they appear on the vendor page. */
export type Group = "order-now" | "order-by" | "ok" | "liquidate" | "no-demand";
export const GROUP_ORDER: Group[] = ["order-now", "order-by", "ok", "liquidate", "no-demand"];

export type RankedItem = PlannedItem & { group: Group; fastSeller: boolean };

export function groupOf(p: Plan, okAfterWeeks = DEFAULT_OK_AFTER_WEEKS): Group {
  if (p.action === "Order now") return "order-now";
  if (p.action === "Order by") return p.weeksUntilOrder! <= okAfterWeeks ? "order-by" : "ok";
  if (p.action === "Liquidate") return "liquidate";
  return "no-demand";
}

/** Needs action: order now, order within the next weeks, or liquidate. */
export const needsAction = (g: Group) => g === "order-now" || g === "order-by" || g === "liquidate";

/**
 * A vendor's items, most urgent first:
 * order now (most sales at risk first) → order by (soonest date first) →
 * ok (fastest sellers first) → liquidate (highest stock value first) → no demand.
 * Fast sellers (★) are the top 20% by weekly demand among items sold in the last 90 days.
 */
export function rankItems(items: PlannedItem[], okAfterWeeks = DEFAULT_OK_AFTER_WEEKS): RankedItem[] {
  const selling = items
    .filter((x) => x.item.salesCost90 > 0 && x.plan.weeklyDemand > 0)
    .sort((a, b) => b.plan.weeklyDemand - a.plan.weeklyDemand);
  const fastCount = selling.length ? Math.max(1, Math.ceil(selling.length * FAST_SELLER_SHARE)) : 0;
  const fast = new Set(selling.slice(0, fastCount));

  const within = (a: RankedItem, b: RankedItem): number => {
    switch (a.group) {
      case "order-now":
        return b.plan.salesAtRisk - a.plan.salesAtRisk || b.plan.weeklyDemand - a.plan.weeklyDemand;
      case "order-by":
        return a.plan.weeksUntilOrder! - b.plan.weeksUntilOrder!;
      case "ok":
        return b.plan.weeklyDemand - a.plan.weeklyDemand;
      case "liquidate":
        return b.item.stockValue - a.item.stockValue;
      default:
        return 0;
    }
  };

  return items
    .map((x) => ({ ...x, group: groupOf(x.plan, okAfterWeeks), fastSeller: fast.has(x) }))
    .sort(
      (a, b) =>
        GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) ||
        within(a, b) ||
        a.item.name.localeCompare(b.item.name),
    );
}

/**
 * Unique key per item row: vendor + item code + name, plus a counter when the
 * same code and name appear twice (or the file has no Item Code column).
 */
export function rowKeys(items: Item[]): string[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = `${item.vendor}\u0000${item.code}\u0000${item.name}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}\u0000${n}`;
  });
}

/** Open orders matched to the items of the current data (see matchOpenOrders). */
export function openOrdersFor(items: Item[], orders: Order[]) {
  const keys = rowKeys(items);
  return matchOpenOrders(
    items.map((item, i) => ({ key: keys[i], code: item.code, vendor: item.vendor, name: item.name })),
    orders,
  );
}

export function summariseVendors(
  items: Item[],
  settings: AppSettings,
  dataDate: string,
  /** Open orders per row key: counted as stock that is already coming (issue #8). */
  onOrder: OnOrder = new Map(),
  /** 2026 brand × month sales, for the Ramadan / Hajj shape of each brand's demand. */
  brandMonths: BrandMonths | null = null,
): { vendors: VendorSummary[]; totals: Totals } {
  const byVendor = new Map<string, VendorSummary>();
  const keys = rowKeys(items);
  const season = seasonFactors(brandMonths, settings.holyDates, isoToDate(dataDate));

  items.forEach((item, index) => {
    // Items with no stock and no sales are hidden. Row keys are still worked
    // out on the full list above, so they match the open orders.
    if (isEmptyItem(item)) return;
    let v = byVendor.get(item.vendor);
    if (!v) {
      const lead = leadTimeFor(item.vendor, settings);
      v = {
        name: item.vendor,
        country: lead.country,
        leadTimeWeeks: lead.weeks,
        items: [],
        urgent: 0,
        soon: 0,
        outOfStock: 0,
        salesAtRisk: 0,
        orderValue: 0,
        otbCost: 0,
        markdownQty: 0,
        markdownCost: 0,
        health: "ok",
      };
      byVendor.set(item.vendor, v);
    }
    const key = keys[index];
    const coming = onOrder.get(key);
    const p = plan(
      item,
      planSettingsFor(item.vendor, settings, dataDate, season(item.brand, orderWindowWeeks(item.vendor, settings))),
      coming?.qty ?? 0,
      // Each order's own arrival; if only a total is known, it arrives on the ETA.
      (coming?.arrivals ?? (coming ? [{ qty: coming.qty, eta: coming.eta }] : [])).map((a) => ({
        qty: a.qty,
        eta: isoToDate(a.eta),
      })),
    );
    const otb = otbFor(item, p, { otbWeeks: settings.otbWeeks, safetyWeeks: settings.safetyWeeks, markdownPct: settings.markdownPct });
    v.items.push(
      coming ? { key, item, plan: p, otb, onOrder: { qty: coming.qty, eta: coming.eta } } : { key, item, plan: p, otb },
    );
    if (otb.qty > 0) v.otbCost += otb.cost;
    v.markdownQty += otb.markdownQty;
    v.markdownCost += otb.markdownCost;
    if (p.action === "Order now") {
      v.urgent++;
      v.orderValue += p.suggestedValue;
    }
    if (isSoon(p, settings.orderCoverWeeks)) v.soon++;
    if (isOutOfStock(p)) v.outOfStock++;
    v.salesAtRisk += p.salesAtRisk;
  });

  const vendors = [...byVendor.values()];
  for (const v of vendors) v.health = v.urgent > 0 ? "urgent" : v.soon > 0 ? "soon" : "ok";

  // Most urgent items first, then the most sales at risk, then orders due soon, then by name.
  vendors.sort(
    (a, b) =>
      b.urgent - a.urgent ||
      b.salesAtRisk - a.salesAtRisk ||
      b.soon - a.soon ||
      a.name.localeCompare(b.name),
  );

  const totals = vendors.reduce<Totals>(
    (t, v) => ({
      salesAtRisk: t.salesAtRisk + v.salesAtRisk,
      outOfStock: t.outOfStock + v.outOfStock,
      orderNow: t.orderNow + v.urgent,
      orderValue: t.orderValue + v.orderValue,
      otbCost: t.otbCost + v.otbCost,
      markdownQty: t.markdownQty + v.markdownQty,
      markdownCost: t.markdownCost + v.markdownCost,
    }),
    { salesAtRisk: 0, outOfStock: 0, orderNow: 0, orderValue: 0, otbCost: 0, markdownQty: 0, markdownCost: 0 },
  );

  return { vendors, totals };
}

// ---------- dashboard lists: the items behind each number ----------

export type ListView = "sales-at-risk" | "out-of-stock" | "order-now" | "order-value" | "order-soon" | "otb" | "markdown";

export const LIST_VIEWS: Record<ListView, { title: string; explain: string; metric: "risk" | "value" | "otb" | "markdown" }> = {
  "sales-at-risk": {
    title: "Sales at risk",
    explain: "Items that will be out of stock before a new order could arrive, biggest loss first.",
    metric: "risk",
  },
  "out-of-stock": {
    title: "Out of stock",
    explain: "Items with no stock that are still selling, biggest sales at risk first.",
    metric: "risk",
  },
  "order-now": {
    title: "Order now",
    explain: "Items past their last safe order date, biggest sales at risk first.",
    metric: "risk",
  },
  "order-value": {
    title: "Suggested order value",
    explain: "What to order now, largest order value at cost first.",
    metric: "value",
  },
  otb: {
    title: "Open to buy",
    explain: "Items that still need buying for the OTB period, largest OTB at cost first.",
    metric: "otb",
  },
  markdown: {
    title: "Markdown",
    explain: "Excess stock beyond the OTB period's sales and safety stock: units to mark down, most first.",
    metric: "markdown",
  },
  "order-soon": {
    title: "Order soon",
    explain: "Items to order within the next order-cover weeks, soonest first.",
    metric: "value",
  },
};

/** Only the five real list names count (not built-in names such as "toString"). */
export const isListView = (v: string | null): v is ListView =>
  v !== null && Object.prototype.hasOwnProperty.call(LIST_VIEWS, v);

/** The items behind one dashboard number, sorted the way the list shows them. */
export function listFor(view: ListView, items: RankedItem[]): RankedItem[] {
  const byRisk = (a: RankedItem, b: RankedItem) =>
    b.plan.salesAtRisk - a.plan.salesAtRisk || b.plan.weeklyDemand - a.plan.weeklyDemand;
  switch (view) {
    case "sales-at-risk":
      return items.filter((r) => r.plan.salesAtRisk > 0).sort(byRisk);
    case "out-of-stock":
      return items.filter((r) => isOutOfStock(r.plan)).sort(byRisk);
    case "order-now":
      return items.filter((r) => r.plan.action === "Order now").sort(byRisk);
    case "order-value":
      return items
        .filter((r) => r.plan.action === "Order now" && r.plan.suggestedValue > 0)
        .sort((a, b) => b.plan.suggestedValue - a.plan.suggestedValue);
    case "otb":
      return items.filter((r) => r.otb.qty > 0).sort((a, b) => b.otb.cost - a.otb.cost);
    case "markdown":
      return items.filter((r) => r.otb.markdownQty > 0).sort((a, b) => b.otb.markdownQty - a.otb.markdownQty);
    case "order-soon":
      return items
        .filter((r) => r.group === "order-by")
        .sort((a, b) => (a.plan.weeksUntilOrder ?? 0) - (b.plan.weeksUntilOrder ?? 0));
  }
}
