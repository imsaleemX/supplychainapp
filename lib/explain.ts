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

/** Number with thousands separators and at most one decimal; negatives use a real minus sign (−). */
const fmt = (n: number, decimals = 1) => {
  const f = 10 ** decimals;
  const r = Math.round(n * f) / f;
  const text = Math.abs(r).toLocaleString("en-US", { maximumFractionDigits: decimals });
  return r < 0 ? `−${text}` : text;
};

/**
 * Builds the "Why" line, for example:
 * "19 wks lead + 10 wks safety + 13 wks order cover = 42 wks × 42/wk ≈ 1,764 − 0 stock − 0 on order = 1,764".
 * The numbers shown always add up to the suggested quantity.
 */
export function whyLine(p: Plan, s: Pick<PlanSettings, "leadTimeWeeks" | "safetyWeeks" | "orderCoverWeeks">): string {
  const weeks = s.leadTimeWeeks + s.safetyWeeks + s.orderCoverWeeks;
  const head =
    `${fmt(s.leadTimeWeeks)} wks lead + ${fmt(s.safetyWeeks)} wks safety + ${fmt(s.orderCoverWeeks)} wks order cover` +
    ` = ${fmt(weeks)} wks × ${fmt(p.weeklyDemand)}/wk ≈ `;
  const tail = p.suggestedQty > 0 ? "" : " (nothing to order yet)";

  const wholeUnits = Number.isInteger(p.stockQty) && Number.isInteger(p.onOrderQty);
  if (wholeUnits) {
    // Whole units: show the target rounded up, so the subtraction lands exactly on the quantity.
    const target = Math.ceil(p.targetQty - 1e-9);
    const result = target - p.stockQty - p.onOrderQty;
    return `${head}${fmt(target, 0)} − ${fmt(p.stockQty, 0)} stock − ${fmt(p.onOrderQty, 0)} on order = ${fmt(result, 0)}${tail}`;
  }

  // Part units (e.g. 50.5 in stock): show one decimal, then say how it is rounded up.
  const target = Math.round(p.targetQty * 10) / 10;
  const stock = Math.round(p.stockQty * 10) / 10;
  const onOrder = Math.round(p.onOrderQty * 10) / 10;
  const result = Math.round((target - stock - onOrder) * 10) / 10;
  const roundedNote = p.suggestedQty > 0 && result !== p.suggestedQty ? `, rounded up to ${fmt(p.suggestedQty, 0)}` : "";
  return `${head}${fmt(target)} − ${fmt(stock)} stock − ${fmt(onOrder)} on order = ${fmt(result)}${roundedNote}${tail}`;
}

/** "1 wk late", "3 wks late", or "" when less than half a week late. Same rule in the panel and the table. */
export function lateText(weeksLate: number): string {
  const n = Math.round(weeksLate);
  return n >= 1 ? `${n} ${n === 1 ? "wk" : "wks"} late` : "";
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
