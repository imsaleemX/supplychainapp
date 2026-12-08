// Open-to-buy (OTB) and markdown per item (owner's rules, 8 Dec 2026).
// Pure functions so they can be tested.

import type { Item, Plan } from "./cover.ts";

export type OtbSettings = {
  /** Weeks of planned sales the OTB covers (default 26). */
  otbWeeks: number;
  /** Closing stock wanted at the end of the period, in weeks of sales (the safety weeks). */
  safetyWeeks: number;
  /** Markdown on excess stock, in percent (default 10). */
  markdownPct: number;
};

export type Otb = {
  /** Planned sales for the period: weekly demand × OTB weeks. */
  plannedSales: number;
  /** Closing stock wanted: weekly demand × safety weeks. */
  closingStock: number;
  /**
   * Open to buy, in units: planned sales + closing stock − stock − on order.
   * Negative = more is already in stock or on order than will be needed.
   */
  qty: number;
  /** OTB qty × unit cost (negative when over-bought). */
  cost: number;
  /** Excess units to put on markdown: the over-bought part, but only what is in stock now. */
  markdownQty: number;
  /** What the markdown gives away: markdown qty × average selling price × markdown %. */
  markdownCost: number;
};

/**
 * OTB = planned sales (next N weeks) + closing stock − stock on hand − on order.
 * Example: 10/wk, 26 wks + 10 safety, 50 in stock → 360 − 50 = 310 to buy.
 * Markdown qty = the excess when OTB is negative, limited to the stock on hand
 * (stock still on order can't be marked down yet).
 */
export function otbFor(item: Item, plan: Plan, s: OtbSettings): Otb {
  const plannedSales = plan.weeklyDemand * s.otbWeeks;
  const closingStock = plan.weeklyDemand * s.safetyWeeks;
  const qty = Math.round(plannedSales + closingStock - plan.stockQty - plan.onOrderQty);
  const markdownQty = qty < 0 ? Math.min(-qty, Math.round(plan.stockQty)) : 0;
  return {
    plannedSales,
    closingStock,
    qty,
    cost: qty * item.unitCost,
    markdownQty,
    markdownCost: markdownQty * plan.avgPrice * (s.markdownPct / 100),
  };
}
