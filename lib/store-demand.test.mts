import { test } from "node:test";
import assert from "node:assert/strict";
import { excess, parseDemand, sortLines, storeLines, withoutRequests, withRequest } from "./store-demand.ts";
import type { Item } from "./cover.ts";

const item = (over: Partial<Item>): Item => ({
  code: "C1", name: "Sample", vendor: "Vendor A", brand: "Brand A",
  qty23: 0, qty24: 0, qty25: 0, qty26: 0, sales26: 0, stockQty: 0,
  unitCost: 1, stockValue: 0, salesCostMtd: 0, salesCost90: 0, ...over,
});
// 31 Dec: 2026 is a full year, so no annualising.
const yearEnd = new Date(2026, 11, 31);

test("a store's suggestion is the item's forecast × the store's brand share × the window", () => {
  // 520 units in 2026 and in 2025 (0% growth) = 10 a week; the store has 10% of Brand A; 13 weeks.
  const [line] = storeLines([item({ qty25: 520, qty26: 520, stockQty: 300 })], { "Brand A": 0.1 }, yearEnd, 13);
  assert.equal(line.suggested, 13);
  assert.equal(line.myQty26, 52);
  assert.equal(line.myQty25, 52);
  assert.equal(line.allQty26, 520);
  assert.equal(line.stock, 300);
});

test("only items of brands the store sells, that sold or have stock, biggest suggestion first", () => {
  const lines = storeLines(
    [
      item({ code: "A1", qty25: 52, qty26: 52 }),
      item({ code: "A2", qty25: 520, qty26: 520 }),
      item({ code: "A3" }), // no sales, no stock
      item({ code: "B1", brand: "Brand B", qty26: 999 }), // brand the store doesn't sell
    ],
    { "Brand A": 0.5 },
    yearEnd,
    13,
  );
  assert.deepEqual(lines.map((l) => l.code), ["A2", "A1"]);
});

test("a request more than 20% over the suggestion is excess", () => {
  assert.equal(excess(120, 100), null);
  assert.equal(excess(121, 100), 21);
  assert.equal(excess(5, 0), 5);
  assert.equal(excess(0, 100), null);
});

test("requests are saved per store; qty 0 removes one; a change re-opens a submitted demand", () => {
  let all = withRequest({}, "101", "C1", 10, "display", "2026-12-11T10:00:00Z");
  all = withRequest(all, "101", "C2", 5, "", "2026-12-11T10:01:00Z");
  all = { ...all, "101": { ...all["101"], submittedAt: "2026-12-11T11:00:00Z" } };
  all = withRequest(all, "101", "C2", 0, "", "2026-12-11T12:00:00Z");
  assert.deepEqual(Object.keys(all["101"].requests), ["C1"]);
  assert.equal(all["101"].submittedAt, null);
  assert.equal(all["101"].requests.C1.note, "display");
});

test("broken saved demand is ignored line by line", () => {
  const parsed = parseDemand({
    "101": { requests: { C1: { qty: 3, note: "x", updatedAt: "t" }, C2: { qty: -1, updatedAt: "t" }, C3: "junk" }, submittedAt: 5 },
    "102": "junk",
  });
  assert.deepEqual(parsed, { "101": { requests: { C1: { qty: 3, note: "x", updatedAt: "t" } }, submittedAt: null } });
});

test("removing requests for items no longer in the file re-opens the demand", () => {
  let all = withRequest({}, "101", "C1", 10, "", "2026-12-11T10:00:00Z");
  all = withRequest(all, "101", "C2", 5, "", "2026-12-11T10:01:00Z");
  all = { ...all, "101": { ...all["101"], submittedAt: "2026-12-11T11:00:00Z" } };
  const after = withoutRequests(all, "101", ["C2", "C9"]);
  assert.deepEqual(Object.keys(after["101"].requests), ["C1"]);
  assert.equal(after["101"].submittedAt, null);
  // Nothing to remove: unchanged.
  assert.equal(withoutRequests(all, "101", ["C9"]), all);
  assert.equal(withoutRequests(all, "999", ["C1"]), all);
});

test("yearly units, forecast and the estimated warehouse / stores stock split", () => {
  // 2025: 400, 2026: 520 (+30%), stock 101, 70% in warehouses.
  const [line] = storeLines([item({ qty23: 100, qty24: 200, qty25: 400, qty26: 520, stockQty: 101 })], { "Brand A": 0.5 }, yearEnd, 13, 0.7);
  assert.deepEqual(line.allQty, [100, 200, 400, 520]);
  // 2026 is scaled to a full year (about 520), growth repeats 2025 → 2026 (about +30%).
  assert.ok(Math.abs(line.annual26 - 520) < 2);
  assert.ok(Math.abs(line.growth - (line.annual26 / 400 - 1)) < 1e-9);
  assert.ok(Math.abs(line.forecast27 - line.annual26 * (1 + line.growth)) < 1e-9);
  assert.ok(Math.abs(line.weekly - line.forecast27 / 52) < 1e-9);
  assert.equal(line.warehouseStock, 71);
  assert.equal(line.storesStock, 30);
  // Without stock shares there is no split.
  assert.equal(storeLines([item({ qty26: 5, stockQty: 3 })], { "Brand A": 1 }, yearEnd, 13)[0].warehouseStock, null);
});

test("monthly averages are 2026 so far, for all stores and the store", () => {
  // 1,200 units in the full year 2026; the store has 25% of the brand.
  const [line] = storeLines([item({ qty26: 1200 })], { "Brand A": 0.25 }, yearEnd, 13);
  assert.ok(Math.abs(line.allMonthly - line.annual26 / 12) < 1e-9);
  assert.ok(Math.abs(line.allMonthly - 100) < 1);
  assert.ok(Math.abs(line.myMonthly - line.allMonthly * 0.25) < 1e-9);
});

test("the table sorts by any column, both ways; text alphabetically, missing numbers last", () => {
  const lines = storeLines(
    [
      item({ code: "C1", name: "banana", vendor: "Vendor B", qty26: 10, stockQty: 5 }),
      item({ code: "C2", name: "Apple", vendor: "vendor a", qty26: 30, stockQty: 1 }),
      item({ code: "C3", name: "cherry", vendor: "Vendor C", qty26: 20, stockQty: 9 }),
    ],
    { "Brand A": 1 },
    yearEnd,
    13,
  );
  const codes = (l: { code: string }[]) => l.map((x) => x.code).join(",");
  assert.equal(codes(sortLines(lines, "name", "asc")), "C2,C1,C3"); // A→Z, ignoring capitals
  assert.equal(codes(sortLines(lines, "name", "desc")), "C3,C1,C2");
  assert.equal(codes(sortLines(lines, "vendor", "asc")), "C2,C1,C3");
  assert.equal(codes(sortLines(lines, "allQty26", "desc")), "C2,C3,C1");
  assert.equal(codes(sortLines(lines, "stock", "asc")), "C2,C1,C3");
  assert.equal(codes(sortLines(lines, "requested", "desc", { C3: 7, C1: 2 })), "C3,C1,C2");
  // No stock split (null) goes last both ways.
  const byCode = (c: string) => lines.find((l) => l.code === c)!;
  const mixed = [{ ...byCode("C1"), warehouseStock: null }, { ...byCode("C2"), warehouseStock: 4 }];
  assert.equal(codes(sortLines(mixed, "warehouseStock", "asc")), "C2,C1");
  assert.equal(codes(sortLines(mixed, "warehouseStock", "desc")), "C2,C1");
});

test("ties show the best sellers first, so the default order matches the list as built; blank vendors go last", () => {
  const lines = storeLines(
    [
      item({ code: "C1", name: "Alpha", vendor: "", qty26: 1, stockQty: 1 }),
      item({ code: "C2", name: "Beta", vendor: "Vendor B", qty26: 3, stockQty: 1 }),
      item({ code: "C3", name: "Gamma", vendor: "Vendor A", qty26: 2, stockQty: 1 }),
    ],
    { "Brand A": 1 }, // a few units a year over 1 week: every suggestion rounds to 0
    yearEnd,
    1,
  );
  const codes = (l: { code: string }[]) => l.map((x) => x.code).join(",");
  assert.equal(codes(lines), "C2,C3,C1");
  assert.equal(codes(sortLines(lines, "suggested", "desc")), codes(lines));
  assert.equal(codes(sortLines(lines, "vendor", "asc")), "C3,C2,C1");
  assert.equal(codes(sortLines(lines, "vendor", "desc")), "C2,C3,C1");
});

test("spot and forward cover in weeks, the same as the rest of the app; none when nothing sold", () => {
  // Stock worth 700; 70 of sales cost this month so far; 900 in the last 90 days.
  const [line] = storeLines(
    [item({ qty26: 10, stockQty: 70, stockValue: 700, salesCostMtd: 70, salesCost90: 900 })],
    { "Brand A": 1 },
    yearEnd,
    13,
  );
  assert.ok(Math.abs(line.spotCover! - 700 / ((70 / yearEnd.getUTCDate()) * 7)) < 1e-9); // days of the month so far
  assert.ok(Math.abs(line.forwardCover! - 700 / (900 / (90 / 7))) < 1e-9);
  const [none] = storeLines([item({ qty25: 5, stockQty: 3, stockValue: 30 })], { "Brand A": 1 }, yearEnd, 13);
  assert.equal(none.spotCover, null);
  assert.equal(none.forwardCover, null);
});
