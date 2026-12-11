// Checks the commercial overview (issue #35). Made-up sample data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Item } from "./cover.ts";
import { brandHistory, brandMonthTable, fullMonths, mainVendors, monthlyPlan, peaksByDate, segmentMix, storeRows } from "./overview.ts";
import type { BrandMonths } from "./recent-sales.ts";

// Data as of 10 Dec 2026: December is 10 of 31 days.
const dataDate = new Date(Date.UTC(2026, 11, 10));
const item = (over: Partial<Item>): Item => ({
  code: "C1", name: "Sample", vendor: "Vendor A", brand: "Brand A",
  qty23: 0, qty24: 0, qty25: 0, qty26: 0, sales26: 0, stockQty: 0,
  unitCost: 1, stockValue: 0, salesCostMtd: 0, salesCost90: 0, ...over,
});
const months = (qty: number[]): BrandMonths[string] =>
  qty.map((q, i) => ({ month: i + 1, value: q * 10, qty: q, gp: null, asp: null }));

test("the data date's month is scaled up to a full month and marked as an estimate; later months are unknown", () => {
  const full = fullMonths([10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 31], dataDate);
  assert.equal(full.values[0], 10);
  assert.ok(Math.abs(full.values[11]! - 31 * 31 / 10) < 1e-9); // 31 in 10 days → 96.1 in 31
  assert.equal(full.estimated[11], true);
  assert.equal(full.estimated[10], false);
  const mid = fullMonths([5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5], new Date(Date.UTC(2026, 5, 30)));
  assert.equal(mid.values[5], 5); // 30 June is a whole month
  assert.equal(mid.values[6], null); // July not known yet
});

test("brands by month: units or value, biggest brand first, with month totals and the real year so far", () => {
  const bm: BrandMonths = { "Brand A": months([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0]), "Brand B": months([5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 0]) };
  const t = brandMonthTable(bm, "qty", dataDate);
  assert.deepEqual(t.rows.map((r) => r.brand), ["Brand B", "Brand A"]);
  assert.equal(t.totals[0], 6);
  assert.equal(t.ytd, 66);
  assert.equal(brandMonthTable(bm, "value", dataDate).rows[0].months[0], 50);
});

test("brand history adds up each year and each item's own 2027 forecast", () => {
  const h = brandHistory(
    [
      item({ code: "A1", qty25: 100, qty26: 200 }),
      item({ code: "A2", qty23: 10, qty24: 20, qty25: 30, qty26: 30 }),
      item({ code: "B1", brand: "Brand B", qty26: 5 }),
      item({ code: "X", brand: undefined, qty26: 999 }), // no brand: left out
    ],
    new Date(Date.UTC(2026, 11, 31)),
  );
  assert.deepEqual(h.map((x) => x.brand), ["Brand A", "Brand B"]);
  const a = h[0];
  assert.equal(a.y25, 130);
  assert.equal(a.ytd26, 230);
  assert.equal(a.items, 2);
  // A1 doubles (+100%, the cap); A2 is flat.
  assert.ok(Math.abs(a.forecast27 - (a.full26 * 200 / 230) * 2 - (a.full26 * 30 / 230)) < 1e-6);
});

test("2027 months follow the 2026 pattern; peaks need more stock and get an order-by date", () => {
  // Brand A sells 10 a month, but 40 in May; 2027 forecast 1,200 units.
  const bm: BrandMonths = { "Brand A": months([10, 10, 10, 10, 40, 10, 10, 10, 10, 10, 10, 10 * 10 / 31]) };
  const history = [{ brand: "Brand A", y23: 0, y24: 0, y25: 0, ytd26: 0, full26: 0, forecast27: 1200, items: 1 }];
  const [plan] = monthlyPlan(bm, history, dataDate, { "Brand A": 10 });
  assert.equal(plan.average, 100);
  const total = plan.months.reduce((a, m) => a + m.units, 0);
  assert.ok(Math.abs(total - 1200) < 1e-6); // the months add up to the year
  const may = plan.months[4];
  assert.ok(Math.abs(may.units - 1200 * 40 / 150) < 1e-6); // 320
  assert.equal(may.peak, true);
  assert.ok(Math.abs(may.extra - 220) < 1e-6);
  // 1 May 2027 minus 10 weeks = 20 Feb 2027.
  assert.equal(may.orderBy.toISOString().slice(0, 10), "2027-02-20");
  assert.equal(plan.months[0].peak, false);
  assert.equal(plan.months[11].estimated, true); // December 2026 was scaled up
  assert.deepEqual(peaksByDate([plan]).map((p) => p.month), [4]);
  assert.deepEqual(peaksByDate([plan], 500), []); // +220 is below a 500-unit minimum
  // No forecast or no monthly sales: no plan.
  assert.equal(monthlyPlan(bm, [{ ...history[0], forecast27: 0 }], dataDate, {}).length, 0);
});

test("with a mid-year data date, months not reached yet count as an average month (est.), not zero", () => {
  // Data as of 30 June: Jan–Jun known (10 a month), Jul–Dec not yet. 2027 forecast 1,200.
  const bm: BrandMonths = { "Brand A": months([10, 10, 10, 10, 10, 10, 0, 0, 0, 0, 0, 0]) };
  const history = [{ brand: "Brand A", y23: 0, y24: 0, y25: 0, ytd26: 60, full26: 120, forecast27: 1200, items: 1 }];
  const [plan] = monthlyPlan(bm, history, new Date(Date.UTC(2026, 5, 30)), {});
  for (const m of plan.months) assert.ok(Math.abs(m.units - 100) < 1e-9);
  assert.equal(plan.months.some((m) => m.peak), false); // no false peaks in Jan–Jun
  assert.equal(plan.months[6].estimated, true);
  assert.equal(plan.months[0].estimated, false);
});

test("a brand's main vendor is the one with the most 2026 units", () => {
  assert.deepEqual(
    mainVendors([
      item({ code: "1", vendor: "Vendor A", qty26: 5 }),
      item({ code: "2", vendor: "Vendor B", qty26: 9 }),
      item({ code: "3", vendor: "Vendor A", qty26: 3 }),
    ]),
    { "Brand A": "Vendor B" },
  );
});

test("stores: units by brand and month, biggest first; sales mix by store type", () => {
  const stores = [
    { code: "1", name: "Store A", segment: "Mall", sales26: 100 },
    { code: "2", name: "Store B", segment: "Airport", sales26: 300 },
    { code: "3", name: "Store C", segment: "Mall", sales26: 50 },
    { code: "4", name: "Warehouse", segment: "WHS" }, // no sales, no units: left out of the mix
  ];
  const qty = { "1": { "Brand A": 10, "Brand B": 5 }, "2": { "Brand A": 30 }, "3": { "Brand A": 0 } };
  const rows = storeRows(stores, qty, { "1": [1, 2, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, dataDate);
  assert.deepEqual(rows.map((r) => r.code), ["2", "1"]); // store 3 sold nothing
  assert.equal(rows[1].units, 15);
  assert.equal(rows[1].months[2], 3);
  // Store 2 has no monthly figures (e.g. data saved before they were kept): "no data", not zeros.
  assert.equal(rows[0].hasMonths, false);
  assert.deepEqual(rows[0].months, Array(12).fill(null));
  assert.deepEqual(segmentMix(stores, qty), [
    { segment: "Airport", sales: 300, units: 30, stores: 1 },
    { segment: "Mall", sales: 150, units: 15, stores: 2 },
  ]);
});
