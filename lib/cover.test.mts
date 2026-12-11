// Checks the forecast & order engine against issue #1's acceptance criteria.
// Run with: npm test   (uses Node's built-in test runner, no extra packages)
import { test } from "node:test";
import assert from "node:assert/strict";
import { annualise, covers, dayOfYear, isEmptyItem, plan, weeksOutOfStockBefore, yearlyGrowth, yearOnYear, type Item, type PlanSettings } from "./cover.ts";

const DATA_DATE = new Date(Date.UTC(2026, 11, 7)); // 7 Dec 2026
const SETTINGS: PlanSettings = {
  leadTimeWeeks: 19,
  safetyWeeks: 10,
  orderCoverWeeks: 13,
  dataDate: DATA_DATE,
};

// Made-up item. Override fields per test.
function item(over: Partial<Item> = {}): Item {
  return {
    code: "TEST-1",
    name: "Sample item",
    vendor: "Sample vendor",
    qty23: 0,
    qty24: 0,
    qty25: 0,
    qty26: 0,
    sales26: 0,
    stockQty: 0,
    unitCost: 5,
    stockValue: 0,
    salesCostMtd: 0,
    salesCost90: 100,
    ...over,
  };
}

// An item selling exactly `perWeek` units a week with one year of history (0% growth).
function steady(perWeek: number, over: Partial<Item> = {}): Item {
  const qty26 = (perWeek * 52 * dayOfYear(DATA_DATE)) / 365; // so annualised = perWeek × 52
  return item({ qty26, sales26: qty26 * 20, ...over });
}

const close = (actual: number, expected: number, tol = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tol, `expected ${expected}, got ${actual}`);

test("7 Dec 2026 is day 341 of the year", () => {
  assert.equal(dayOfYear(DATA_DATE), 341);
});

test("annualise: 300 units by 7 Dec 2026 ≈ 321 for the full year", () => {
  close(annualise(300, DATA_DATE), 300 / (341 / 365));
  assert.equal(Math.round(annualise(300, DATA_DATE)), 321);
});

test("growth: 100 → 150 → 225 is +50%", () => {
  close(yearlyGrowth([0, 100, 150, 225]), 0.5);
});

test("growth: last year's change is repeated for next year (a drop stays a drop)", () => {
  // 807 → 2565 → 1989: last year fell 22.5%, so next year is forecast to fall 22.5% too
  close(yearlyGrowth([0, 807, 2565, 1989]), 1989 / 2565 - 1);
});

test("growth: proportional to last year, not doubled (owner's example; still used for the year-on-year view)", () => {
  // 23 → 1,057 → 2,005: last year +89.7%
  close(yearlyGrowth([0, 23, 1057, 2005]), 2005 / 1057 - 1);
});

test("the order plan uses 2026 only: earlier years don't change the 2027 forecast (owner, 11 Dec 2026)", () => {
  const p = plan(item({ qty24: 23, qty25: 1057, qty26: 2005 * (341 / 365) }), SETTINGS);
  close(p.forecast27, 2005); // no growth set: 2027 = 2026's full-year pace
  close(p.growth, 0);
});

test("growth: no sales in the year before means 0% (new or restarted item)", () => {
  assert.equal(yearlyGrowth([0, 500, 0, 300]), 0);
});

test("year-on-year changes for the chart", () => {
  const yoy = yearOnYear([0, 100, 150, 225]);
  assert.equal(yoy[0], null);
  assert.equal(yoy[1], null); // nothing sold the year before
  close(yoy[2]!, 0.5);
  close(yoy[3]!, 0.5);
});

test("growth is limited to −50% … +100%", () => {
  assert.equal(yearlyGrowth([10, 100, 1000, 10000]), 1);
  assert.equal(yearlyGrowth([1000, 100, 10, 1]), -0.5);
});

test("only one year of sales means 0% growth", () => {
  assert.equal(yearlyGrowth([0, 0, 0, 500]), 0);
  assert.equal(yearlyGrowth([0, 0, 0, 0]), 0);
});

test("forecast 2027 = annualised 2026 × (1 + the growth set in Settings), weekly = forecast ÷ 52 × season factor", () => {
  const p = plan(item({ qty24: 100, qty25: 150, qty26: 225 * (341 / 365) }), { ...SETTINGS, growth: 0.2 });
  close(p.annualised26, 225);
  close(p.growth, 0.2);
  close(p.forecast27, 270);
  close(p.weeklyDemand, 270 / 52);
  // A window in the brand's strong season: 1.5 × an average week.
  const inSeason = plan(item({ qty26: 225 * (341 / 365) }), { ...SETTINGS, growth: 0.2, seasonFactor: 1.5 });
  close(inSeason.weeklyDemand, (270 / 52) * 1.5);
  close(inSeason.forecast27, 270); // the year's total doesn't change
  // Growth is kept between −50% and +100%.
  close(plan(item({ qty26: 100 }), { ...SETTINGS, growth: 5 }).growth, 1);
});

test("order quantity: 10/wk, stock 50 → 10 × (19 + 10 + 13) − 50 = 370", () => {
  const p = plan(steady(10, { stockQty: 50 }), SETTINGS);
  close(p.weeklyDemand, 10);
  assert.equal(p.suggestedQty, 370);
  close(p.suggestedValue, 370 * 5);
});

test("last order date: 5 weeks of stock → ORDER NOW, 24 weeks late", () => {
  const p = plan(steady(10, { stockQty: 50 }), SETTINGS);
  close(p.weeksLeft!, 5);
  close(p.weeksUntilOrder!, -24);
  assert.equal(p.action, "Order now");
  close(p.lastOrderDate!.getTime(), DATA_DATE.getTime() - 24 * 7 * 86400000, 1);
});

test("40 weeks of stock → order by data date + 11 weeks", () => {
  const p = plan(steady(10, { stockQty: 400 }), SETTINGS);
  assert.equal(p.action, "Order by");
  close(p.weeksUntilOrder!, 11);
  const expected = new Date(Date.UTC(2027, 1, 22)); // 7 Dec 2026 + 77 days
  assert.equal(p.lastOrderDate!.toISOString().slice(0, 10), expected.toISOString().slice(0, 10));
});

test("on the order date, the suggestion is 13 weeks of sales (not 0)", () => {
  const p = plan(steady(10, { stockQty: 290 }), SETTINGS); // exactly lead + safety weeks
  close(p.weeksUntilOrder!, 0);
  assert.equal(p.action, "Order now");
  assert.equal(p.suggestedQty, 130);
});

test("open orders count as stock", () => {
  const p = plan(steady(10, { stockQty: 50 }), SETTINGS, 200);
  close(p.weeksLeft!, 25);
  assert.equal(p.suggestedQty, 420 - 250);
});

test("sales at risk = max(0, 19 − weeks left) × weekly demand × average price", () => {
  const p = plan(steady(10, { stockQty: 50 }), SETTINGS); // avg price 20
  close(p.weeksOutOfStock, 14);
  close(p.salesAtRisk, 14 * 10 * 20);
  const safe = plan(steady(10, { stockQty: 400 }), SETTINGS);
  assert.equal(safe.salesAtRisk, 0);
});

test("negative stock counts as 0", () => {
  const p = plan(steady(10, { stockQty: -120 }), SETTINGS);
  assert.equal(p.stockQty, 0);
  close(p.weeksLeft!, 0);
  assert.equal(p.suggestedQty, 420);
});

test("no forecast demand → no order suggestion", () => {
  const p = plan(item({ qty26: 0, stockQty: 0, salesCost90: 0 }), SETTINGS);
  assert.equal(p.action, "No demand");
  assert.equal(p.suggestedQty, 0);
  assert.equal(p.lastOrderDate, null);
});

test("stock but no sales in the last 90 days → Liquidate, no order", () => {
  const p = plan(steady(10, { stockQty: 80, salesCost90: 0 }), SETTINGS);
  assert.equal(p.action, "Liquidate");
  assert.equal(p.suggestedQty, 0);
});

test("spot cover uses this month's sales up to the data date; forward cover the 90-day sales", () => {
  // 7 Dec: MTD sales cost 70 over 7 days = 70 a week. 90-day sales cost 1286 ≈ 100 a week.
  const c = covers(item({ stockValue: 700, salesCostMtd: 70, salesCost90: 1286 }), DATA_DATE);
  close(c.spot!, 10);
  close(c.forward!, 700 / (1286 / (90 / 7)));
});

test("cover is empty with no sales, and negative stock counts as 0", () => {
  const none = covers(item({ stockValue: 500, salesCostMtd: 0, salesCost90: 0 }), DATA_DATE);
  assert.equal(none.spot, null);
  assert.equal(none.forward, null);
  const neg = covers(item({ stockValue: -50, salesCostMtd: 70, salesCost90: 900 }), DATA_DATE);
  assert.equal(neg.spot, 0);
  assert.equal(neg.forward, 0);
});

test("sales at risk with an open order: lost weeks before it arrives still count", () => {
  // 10/wk, 30 in stock (3 wks), 1,000 on order arriving in 19 wks → 16 wks lost
  const eta = new Date(DATA_DATE.getTime() + 19 * 7 * 86400000);
  const p = plan(steady(10, { stockQty: 30 }), SETTINGS, 1000, [{ qty: 1000, eta }]);
  close(p.weeksOutOfStock, 16);
  close(p.salesAtRisk, 16 * 10 * 20);
  assert.equal(p.suggestedQty, 0); // still nothing more to order: 420 − 30 − 1,000 < 0
});

test("open-order timing: arrives in time, arrives late, runs out early", () => {
  close(weeksOutOfStockBefore(19, 3, [{ weeks: 100, etaWeeks: 2 }]), 0); // arrives before the shelf is empty
  close(weeksOutOfStockBefore(19, 3, [{ weeks: 5, etaWeeks: 10 }]), 7 + 4); // 3→10 empty, then 15→19 empty
  close(weeksOutOfStockBefore(19, 3, [{ weeks: 100, etaWeeks: 25 }]), 16); // arrives after the lead time
  close(weeksOutOfStockBefore(19, 5, []), 14); // no open order: as before
  close(weeksOutOfStockBefore(19, 5, [{ weeks: 20, etaWeeks: null }]), 0); // on order without ETA: counted as stock
});

test("several open orders: each one only helps from its own arrival", () => {
  // Review example: 3 wks of stock, a 1-wk order in wk 2, a big order in wk 19.
  // Shelf empty from wk 4 (3 + 1) until wk 19 → 15 wks lost.
  close(weeksOutOfStockBefore(19, 3, [{ weeks: 1, etaWeeks: 2 }, { weeks: 100, etaWeeks: 19 }]), 15);
  // Same orders given in the other order: same answer.
  close(weeksOutOfStockBefore(19, 3, [{ weeks: 100, etaWeeks: 19 }, { weeks: 1, etaWeeks: 2 }]), 15);
  // Two small orders filling the gap back to back: nothing lost.
  close(weeksOutOfStockBefore(19, 3, [{ weeks: 8, etaWeeks: 3 }, { weeks: 8, etaWeeks: 11 }]), 0);
  // An order already overdue (ETA in the past) counts as arriving now.
  close(weeksOutOfStockBefore(19, 0, [{ weeks: 30, etaWeeks: -2 }]), 0);
});

test("plan uses every arrival for sales at risk", () => {
  const week = 7 * 86400000;
  const p = plan(steady(10, { stockQty: 30 }), SETTINGS, 1010, [
    { qty: 10, eta: new Date(DATA_DATE.getTime() + 2 * week) },
    { qty: 1000, eta: new Date(DATA_DATE.getTime() + 19 * week) },
  ]);
  close(p.weeksOutOfStock, 15);
  close(p.salesAtRisk, 15 * 10 * 20);
});

test("an item is empty only with no stock and no sales", () => {
  assert.equal(isEmptyItem(item({ stockQty: 0, qty26: 0, salesCost90: 0 })), true);
  assert.equal(isEmptyItem(item({ stockQty: -5, qty26: 0, salesCost90: 0 })), true);
  assert.equal(isEmptyItem(item({ stockQty: 10, qty26: 0, salesCost90: 0 })), false); // stock to liquidate
  assert.equal(isEmptyItem(item({ stockQty: 0, qty26: 3, salesCost90: 0 })), false); // sold this year
  assert.equal(isEmptyItem(item({ stockQty: 0, qty26: 0, salesCost90: 50 })), false); // sold recently
});
