import { test } from "node:test";
import assert from "node:assert/strict";
import { excess, parseDemand, storeLines, withoutRequests, withRequest } from "./store-demand.ts";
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
