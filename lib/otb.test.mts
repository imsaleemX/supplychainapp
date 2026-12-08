// Checks open-to-buy (OTB) and the markdown quantity.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dayOfYear, plan, type Item, type PlanSettings } from "./cover.ts";
import { otbFor } from "./otb.ts";

const DATA_DATE = new Date(Date.UTC(2026, 11, 7));
const PLAN: PlanSettings = { leadTimeWeeks: 19, safetyWeeks: 10, orderCoverWeeks: 13, dataDate: DATA_DATE };
const OTB = { otbWeeks: 26, safetyWeeks: 10, markdownPct: 10 };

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
const otb = (i: Item, onOrder = 0) => otbFor(i, plan(i, PLAN, onOrder), OTB);

test("OTB = planned sales (26 wks) + closing stock (10 wks) − stock − on order", () => {
  const o = otb(steady(10, { stockQty: 50 }));
  assert.equal(Math.round(o.plannedSales), 260);
  assert.equal(Math.round(o.closingStock), 100);
  assert.equal(o.qty, 310);
  assert.equal(o.cost, 310 * 5);
  assert.equal(o.markdownQty, 0);
});

test("on order reduces OTB", () => {
  assert.equal(otb(steady(10, { stockQty: 50 }), 200).qty, 110);
});

test("over-bought: OTB is negative and the excess in stock is the markdown qty", () => {
  const o = otb(steady(10, { stockQty: 500 })); // needs 360, has 500
  assert.equal(o.qty, -140);
  assert.equal(o.cost, -140 * 5);
  assert.equal(o.markdownQty, 140);
  assert.ok(Math.abs(o.markdownCost - 140 * 20 * 0.1) < 1e-6); // 10% of selling value
});

test("markdown only covers stock on hand, not units still on order", () => {
  const o = otb(steady(10, { stockQty: 100 }), 400); // needs 360, has 100 + 400 coming
  assert.equal(o.qty, -140);
  assert.equal(o.markdownQty, 100);
});

test("no sales: all stock is excess", () => {
  const o = otb(steady(0, { stockQty: 80, salesCost90: 0 }));
  assert.equal(o.qty, -80);
  assert.equal(o.markdownQty, 80);
});

test("the OTB weeks and markdown % come from Settings", () => {
  const i = steady(10, { stockQty: 500 });
  const o = otbFor(i, plan(i, PLAN), { otbWeeks: 52, safetyWeeks: 10, markdownPct: 20 });
  assert.equal(o.qty, 620 - 500);
  assert.equal(o.markdownQty, 0);
});
