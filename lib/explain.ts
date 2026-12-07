// Order suggestion in plain words (issue #6): how much to order, when, and why.
// Pure functions so they can be tested; the item panel only displays the result.

import type { Plan, PlanSettings } from "./cover.ts";

export type Suggestion =
  | {
      kind: "order";
      /** Units to order (0 = nothing needed yet, but an order date still applies). */
      qty: number;
      /** qty × unit cost. */
      value: number;
      /** Place the order now (late by weeksLate) or by a date. */
      when: { now: true; weeksLate: number } | { now: false; date: Date };
      /** The formula with this item's numbers. */
      why: string;
      /** Only for "Order now" items: expected weeks out of stock and lost sales. */
      risk: { weeksOutOfStock: number; salesAtRisk: number } | null;
    }
  | { kind: "none"; reason: string };

const int = (n: number) => Math.round(n).toLocaleString("en-US");
const one = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 });

/**
 * Builds the "Why" line, for example:
 * "19 wks lead + 10 wks safety + 13 wks order cover = 42 wks × 42/wk ≈ 1,764 − 0 stock − 0 on order = 1,764".
 */
export function whyLine(p: Plan, s: Pick<PlanSettings, "leadTimeWeeks" | "safetyWeeks" | "orderCoverWeeks">): string {
  const weeks = s.leadTimeWeeks + s.safetyWeeks + s.orderCoverWeeks;
  // Shown rounded up, so "target − stock − on order" adds up to the suggested qty.
  const target = Math.ceil(p.targetQty - 1e-9);
  const result = target - p.stockQty - p.onOrderQty;
  return (
    `${one(s.leadTimeWeeks)} wks lead + ${one(s.safetyWeeks)} wks safety + ${one(s.orderCoverWeeks)} wks order cover` +
    ` = ${one(weeks)} wks × ${one(p.weeklyDemand)}/wk ≈ ${int(target)}` +
    ` − ${int(p.stockQty)} stock − ${int(p.onOrderQty)} on order = ${int(result)}` +
    (result <= 0 ? " (nothing to order yet)" : "")
  );
}

export function suggest(p: Plan, s: Pick<PlanSettings, "leadTimeWeeks" | "safetyWeeks" | "orderCoverWeeks">): Suggestion {
  if (p.action === "Liquidate") {
    return { kind: "none", reason: "No sales in the last 90 days while there is stock: sell it off, don't reorder." };
  }
  if (p.action === "No demand") {
    return { kind: "none", reason: "No sales forecast for this item, so there is nothing to order." };
  }
  const now = p.action === "Order now";
  return {
    kind: "order",
    qty: p.suggestedQty,
    value: p.suggestedValue,
    when: now ? { now: true, weeksLate: Math.max(0, -p.weeksUntilOrder!) } : { now: false, date: p.lastOrderDate! },
    why: whyLine(p, s),
    risk: now ? { weeksOutOfStock: p.weeksOutOfStock, salesAtRisk: p.salesAtRisk } : null,
  };
}
