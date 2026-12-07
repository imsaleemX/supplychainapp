// Checks the order suggestion against issue #6's acceptance criteria.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dayOfYear, plan, type Item, type PlanSettings } from "./cover.ts";
import { lateText, suggest, whyLine } from "./explain.ts";

const DATA_DATE = new Date(Date.UTC(2026, 11, 7));
const S: PlanSettings = { leadTimeWeeks: 19, safetyWeeks: 10, orderCoverWeeks: 13, dataDate: DATA_DATE };

// Made-up item selling exactly `perWeek` a week (0% growth), price 20, cost 5.
function steady(perWeek: number, over: Partial<Item> = {}): Item {
  const qty26 = (perWeek * 52 * dayOfYear(DATA_DATE)) / 365;
  return {
    code: "T", name: "Sample", vendor: "V",
    qty23: 0, qty24: 0, qty25: 0, qty26, sales26: qty26 * 20,
    stockQty: 0, unitCost: 5, stockValue: 0, salesCostMtd: 0, salesCost90: 100,
    ...over,
  };
}

test("why line matches the issue example: 42 wks × 42/wk = 1,764 − 0 − 0 = 1,764", () => {
  const p = plan(steady(42), S);
  assert.equal(
    whyLine(p, S),
    "19 wks lead + 10 wks safety + 13 wks order cover = 42 wks × 42/wk ≈ 1,764 − 0 stock − 0 on order = 1,764",
  );
});

test("why line adds up to the suggested quantity, with stock and on order", () => {
  const p = plan(steady(10, { stockQty: 50 }), S, 30);
  assert.equal(p.suggestedQty, 340);
  assert.match(whyLine(p, S), /≈ 420 − 50 stock − 30 on order = 340$/);
});

test("order now: quantity, value at cost, weeks late, weeks out of stock and sales at risk", () => {
  const s = suggest(plan(steady(10, { stockQty: 50 }), S), S);
  assert.equal(s.kind, "order");
  if (s.kind !== "order") return;
  assert.equal(s.qty, 370);
  assert.equal(s.value, 370 * 5);
  assert.deepEqual(s.when, { now: true, weeksLate: 24 });
  assert.ok(s.risk);
  assert.ok(Math.abs(s.risk.weeksOutOfStock - 14) < 1e-9);
  assert.ok(Math.abs(s.risk.salesAtRisk - 14 * 10 * 20) < 1e-6);
});

test("order by a date: no risk shown, the last order date is given", () => {
  const s = suggest(plan(steady(10, { stockQty: 380 }), S), S);
  assert.equal(s.kind, "order");
  if (s.kind !== "order") return;
  assert.equal(s.when.now, false);
  if (!s.when.now) assert.equal(s.when.date.toISOString().slice(0, 10), "2027-02-08"); // + 9 weeks
  assert.equal(s.risk, null);
  assert.equal(s.qty, 40);
});

test("enough stock for the whole target: nothing to order yet, the reason says so", () => {
  const s = suggest(plan(steady(10, { stockQty: 500 }), S), S);
  assert.equal(s.kind, "order");
  if (s.kind !== "order") return;
  assert.equal(s.qty, 0);
  assert.match(s.why, /= −80 \(nothing to order yet\)$/);
});

test("liquidate and no-demand items get no order, with a reason", () => {
  const liq = suggest(plan(steady(10, { stockQty: 80, salesCost90: 0 }), S), S);
  assert.equal(liq.kind, "none");
  const none = suggest(plan(steady(0, { stockQty: 0, salesCost90: 0 }), S), S);
  assert.equal(none.kind, "none");
});

test("why line adds up with part units in stock (50.5)", () => {
  const p = plan(steady(10, { stockQty: 50.5 }), S);
  assert.equal(p.suggestedQty, 370); // 420 − 50.5 = 369.5, rounded up
  assert.match(whyLine(p, S), /≈ 420 − 50\.5 stock − 0 on order = 369\.5, rounded up to 370$/);
});

test("why line adds up when the target is fractional and stock is a part unit", () => {
  // 9.983/wk × 42 = 419.3 target, 0.4 in stock → 418.9 → order 419
  const p = plan(steady(419.3 / 42, { stockQty: 0.4 }), S);
  assert.equal(p.suggestedQty, 419);
  assert.match(whyLine(p, S), /≈ 419\.3 − 0\.4 stock − 0 on order = 418\.9, rounded up to 419$/);
});

test("weeks late: '1 wk', 'N wks', nothing under half a week", () => {
  assert.equal(lateText(0.4), "");
  assert.equal(lateText(0.5), "1 wk late");
  assert.equal(lateText(1.2), "1 wk late");
  assert.equal(lateText(24), "24 wks late");
});

test("why line never shows a whole number being rounded up (419.04 → 420)", () => {
  // target 419.54, stock 0.5 → exactly 419.04 → order 420
  const p = plan(steady(419.54 / 42, { stockQty: 0.5 }), S);
  assert.equal(p.suggestedQty, 420);
  assert.match(whyLine(p, S), /≈ 419\.54 − 0\.5 stock − 0 on order = 419\.04, rounded up to 420$/);
});

test("why line adds up with part units on order", () => {
  const p = plan(steady(10, { stockQty: 50 }), S, 20.25);
  assert.equal(p.suggestedQty, 350); // 420 − 50 − 20.25 = 349.75
  assert.match(whyLine(p, S), /≈ 420 − 50 stock − 20\.25 on order = 349\.75, rounded up to 350$/);
});
