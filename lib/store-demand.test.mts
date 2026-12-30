import { test } from "node:test";
import assert from "node:assert/strict";
import { excess, filterLines, NO_FILTERS, parseDemand, sortLines, storeLines, withoutRequests, withRequest } from "./store-demand.ts";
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
  // 2026 is scaled to a full year (about 520). Earlier years are not used: no growth set = 0%.
  assert.ok(Math.abs(line.annual26 - 520) < 2);
  assert.equal(line.growth, 0);
  assert.ok(Math.abs(line.forecast27 - line.annual26 * (1 + line.growth)) < 1e-9);
  assert.ok(Math.abs(line.weekly - line.forecast27 / 52) < 1e-9);
  assert.equal(line.warehouseStock, 71);
  assert.equal(line.storesStock, 30);
  // Without stock shares there is no split.
  assert.equal(storeLines([item({ qty26: 5, stockQty: 3 })], { "Brand A": 1 }, yearEnd, 13)[0].warehouseStock, null);
});

test("store suggestions use the growth set in Settings and the brand's season factor for the window", () => {
  const base = storeLines([item({ qty25: 400, qty26: 520 })], { "Brand A": 0.5 }, yearEnd, 13)[0];
  const shaped = storeLines([item({ qty25: 400, qty26: 520 })], { "Brand A": 0.5 }, yearEnd, 13, null, 0.1, (b, w) => (b === "Brand A" && w === 13 ? 2 : 1))[0];
  assert.ok(Math.abs(shaped.growth - 0.1) < 1e-9);
  assert.ok(Math.abs(shaped.weekly - base.weekly * 1.1 * 2) < 1e-9);
  assert.ok(Math.abs(shaped.suggested - Math.round(shaped.weekly * 0.5 * 13)) < 1e-9);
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

test("forward cover = stock ÷ 2026 units sold a week so far; none when nothing sold in 2026", () => {
  // 520 units in 2026 (about 10 a week), 50 in stock: about 5 weeks. Costs play no part.
  const [line] = storeLines([item({ qty26: 520, stockQty: 50, stockValue: 9999, salesCost90: 1 })], { "Brand A": 1 }, yearEnd, 13);
  assert.ok(Math.abs(line.forwardCover! - 50 / (line.annual26 / 52)) < 1e-9);
  assert.ok(Math.abs(line.forwardCover! - 5) < 0.05);
  const [none] = storeLines([item({ qty25: 5, stockQty: 3 })], { "Brand A": 1 }, yearEnd, 13);
  assert.equal(none.forwardCover, null);
  // Out of stock but selling: 0 weeks.
  assert.equal(storeLines([item({ qty26: 52 })], { "Brand A": 1 }, yearEnd, 13)[0].forwardCover, 0);
});

test("column filters: item text, chosen vendors, stock choice and min / max, all together", () => {
  const lines = storeLines(
    [
      item({ code: "C1", name: "Red Mug", vendor: "Vendor A", qty26: 520, stockQty: 0 }), // out of stock
      item({ code: "C2", name: "Blue Mug", vendor: "Vendor B", qty26: 520, stockQty: 20 }), // about 2 weeks: low
      item({ code: "C3", name: "Blue Bowl", vendor: "Vendor A", qty26: 520, stockQty: 500, collection: "KITCHEN" }),
      item({ code: "C4", name: "Old Plate", vendor: "Vendor C", qty25: 5, stockQty: 9 }), // no 2026 sales: no cover
    ],
    { "Brand A": 1 },
    yearEnd,
    13,
  );
  const codes = (f: Partial<typeof NO_FILTERS>) => filterLines(lines, { ...NO_FILTERS, ...f }).map((l) => l.code).sort().join(",");
  assert.equal(codes({}), "C1,C2,C3,C4");
  assert.equal(codes({ item: "blue" }), "C2,C3");
  assert.equal(codes({ item: "kitchen" }), "C3"); // collection
  assert.equal(codes({ item: "c4" }), "C4"); // code
  assert.equal(codes({ vendors: ["Vendor A"] }), "C1,C3");
  assert.equal(codes({ vendors: [] }), "");
  assert.equal(codes({ stock: "in" }), "C2,C3,C4");
  assert.equal(codes({ stock: "out" }), "C1");
  assert.equal(codes({ stock: "low" }), "C1,C2"); // 0 and about 2 weeks; no cover is not low
  assert.equal(codes({ stockMin: 10, stockMax: 500 }), "C2,C3");
  assert.equal(codes({ item: "mug", vendors: ["Vendor B"], stock: "low" }), "C2");
});

test("warehouse first: the store asks Commercial only for what the warehouse can't cover", async () => {
  const { splitRequest } = await import("./store-demand.ts");
  // Needs 100, warehouse has 30: 30 by transfer, 70 to Commercial; suggestion 90 → 60 for Commercial.
  assert.deepEqual(splitRequest(100, 90, 30), { need: 100, fromWarehouse: 30, toCommercial: 70, commercialSuggested: 60, over: null });
  // Warehouse covers it all: nothing to Commercial, never "over".
  assert.deepEqual(splitRequest(50, 10, 80), { need: 50, fromWarehouse: 50, toCommercial: 0, commercialSuggested: 0, over: null });
  // Warehouse covers the suggestion but not the need: everything sent to Commercial is above its (0) suggestion.
  assert.equal(splitRequest(100, 40, 60).over, 40);
  // More than 20% above Commercial's part is excess: 100 - 20 = 80 vs 50 - 20 = 30.
  assert.equal(splitRequest(100, 50, 20).over, 50);
  // No warehouse estimate: everything goes to Commercial.
  assert.deepEqual(splitRequest(40, 40, null), { need: 40, fromWarehouse: 0, toCommercial: 40, commercialSuggested: 40, over: null });
});

test("a change sent by a browser is refused unless it is well formed", async () => {
  const { parseDemandChange } = await import("./store-demand.ts");
  assert.deepEqual(parseDemandChange({ action: "set", code: "A1", qty: 5, note: "" }), { action: "set", code: "A1", qty: 5, note: "" });
  assert.deepEqual(parseDemandChange({ action: "submit", extra: 1 }), { action: "submit" });
  for (const bad of [
    null,
    { action: "set", code: "A1", qty: -1, note: "" },
    { action: "set", code: "A1", qty: 2.5, note: "" },
    { action: "set", code: "A1", qty: 2_000_000, note: "" },
    { action: "set", code: "", qty: 1, note: "" },
    { action: "remove", codes: "A1" },
    { action: "drop" },
  ]) {
    assert.equal(parseDemandChange(bad), null);
  }
});
