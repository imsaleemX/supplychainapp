// Vendor summary for the manager home (issue #3): runs the forecast & order
// engine for every item and adds the results up per vendor.

import { plan, type Item, type Plan } from "./cover.ts";
import { leadTimeFor, planSettingsFor, type AppSettings, type Country } from "./settings.ts";

/** An item is "order soon" when its last order date is within this many weeks. */
export const SOON_WEEKS = 4;

/** red = has urgent items, amber = something to order within 4 weeks, grey = ok. */
export type Health = "urgent" | "soon" | "ok";

export type PlannedItem = { item: Item; plan: Plan };

export type VendorSummary = {
  name: string;
  country: Country | null;
  leadTimeWeeks: number;
  items: PlannedItem[];
  /** Items past their last order date ("Order now"). */
  urgent: number;
  /** Items whose last order date is within the next 4 weeks. */
  soon: number;
  /** Items with no stock that are still selling. */
  outOfStock: number;
  salesAtRisk: number;
  /** Suggested order value at cost, for the "Order now" items. */
  orderValue: number;
  health: Health;
};

export type Totals = {
  salesAtRisk: number;
  outOfStock: number;
  orderNow: number;
  orderValue: number;
};

/** Out of stock and still selling: nothing on hand, but there is demand. */
export const isOutOfStock = (p: Plan) =>
  p.stockQty <= 0 && (p.action === "Order now" || p.action === "Order by");

const isSoon = (p: Plan) =>
  p.action === "Order by" && p.weeksUntilOrder !== null && p.weeksUntilOrder <= SOON_WEEKS;

export function summariseVendors(
  items: Item[],
  settings: AppSettings,
  dataDate: string,
): { vendors: VendorSummary[]; totals: Totals } {
  const byVendor = new Map<string, VendorSummary>();

  for (const item of items) {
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
        health: "ok",
      };
      byVendor.set(item.vendor, v);
    }
    const p = plan(item, planSettingsFor(item.vendor, settings, dataDate));
    v.items.push({ item, plan: p });
    if (p.action === "Order now") {
      v.urgent++;
      v.orderValue += p.suggestedValue;
    }
    if (isSoon(p)) v.soon++;
    if (isOutOfStock(p)) v.outOfStock++;
    v.salesAtRisk += p.salesAtRisk;
  }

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
    }),
    { salesAtRisk: 0, outOfStock: 0, orderNow: 0, orderValue: 0 },
  );

  return { vendors, totals };
}
