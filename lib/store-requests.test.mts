import { test } from "node:test";
import assert from "node:assert/strict";
import { consolidate, filterRequests, NO_REQUEST_FILTERS, requestsCsv, sortByCollection, type RequestRow } from "./store-requests.ts";
import { storeLines, type AllDemand } from "./store-demand.ts";
import { storeShares, type Store } from "./stores.ts";
import type { Item } from "./cover.ts";

const item = (over: Partial<Item>): Item => ({
  code: "C1", name: "Sample", vendor: "Vendor A", brand: "Brand A",
  qty23: 0, qty24: 0, qty25: 0, qty26: 0, sales26: 0, stockQty: 0,
  unitCost: 1, stockValue: 0, salesCostMtd: 0, salesCost90: 0, ...over,
});
const yearEnd = new Date(2026, 11, 31);
const opts = { dataDate: yearEnd, windowWeeks: 13, whShare: null, growth: 0 };
const stores: Store[] = [
  { code: "S1", name: "Mall One", segment: "Mall" },
  { code: "S2", name: "High Street", segment: "Street" },
  { code: "S3", name: "Quiet", segment: "Mall" },
];
// S1 sells 10% of Brand A, S2 sells 40%, S3 50%.
const brandQty = { S1: { "Brand A": 10 }, S2: { "Brand A": 40 }, S3: { "Brand A": 50 } };
// 520 units in 2026 = 10 a week: S1's 13-week suggestion is 13, S2's is 52.
const items = [item({ code: "A1", qty26: 520, collection: "COL-X" }), item({ code: "A2", name: "Other", qty26: 520 })];
const req = (qty: number, note = "") => ({ qty, note, updatedAt: "2026-12-12T00:00:00Z" });
const demand: AllDemand = {
  S1: { requests: { A1: req(40, "new display"), A2: req(10) }, submittedAt: "2026-12-12T00:00:00Z" },
  S2: { requests: { A1: req(50), GONE: req(5) }, submittedAt: null },
  S3: { requests: { A1: req(0) }, submittedAt: null }, // 0 = no request
};

test("requests are added up per item, with each store's suggestion from the store page's rule", () => {
  const c = consolidate(items, stores, brandQty, demand, opts);
  const a1 = c.rows.find((r) => r.code === "A1")!;
  assert.equal(a1.cells.S1.suggested, 13);
  assert.equal(a1.cells.S2.suggested, 52);
  assert.equal(a1.requested, 90);
  assert.equal(a1.suggested, 65);
  // The same number the store page shows.
  const page = storeLines(items, storeShares(brandQty, "S1"), yearEnd, 13).find((l) => l.code === "A1")!;
  assert.equal(a1.cells.S1.suggested, page.suggested);
  assert.equal(a1.collection, "COL-X");
});

test("a store request or a total more than 20% above the suggestion shows the excess", () => {
  const a1 = consolidate(items, stores, brandQty, demand, opts).rows.find((r) => r.code === "A1")!;
  assert.equal(a1.cells.S1.over, 27); // 40 asked, 13 suggested
  assert.equal(a1.cells.S2.over, null); // 50 asked, 52 suggested
  assert.equal(a1.over, 25); // 90 vs 65: 38% over
  assert.equal(a1.cells.S1.note, "new display");
});

test("only stores that asked are listed; unknown items are counted, not shown", () => {
  const c = consolidate(items, stores, brandQty, demand, opts);
  assert.deepEqual(c.stores.map((s) => [s.code, s.items, s.submittedAt !== null]), [["S1", 2, true], ["S2", 1, false]]);
  assert.equal(c.unlisted, 1);
  assert.equal(c.rows.length, 2);
});

test("requests from a store no longer in the list are counted as unlisted", () => {
  const c = consolidate(items, stores, brandQty, { OLD: { requests: { A1: req(3) }, submittedAt: null } }, opts);
  assert.equal(c.rows.length, 0);
  assert.equal(c.unlisted, 1);
});

test("a store filter keeps its column and works the totals out over it", () => {
  const c = consolidate(items, stores, brandQty, demand, opts);
  const f = filterRequests(c, { ...NO_REQUEST_FILTERS, store: "S2" });
  assert.deepEqual(f.stores.map((s) => s.code), ["S2"]);
  assert.deepEqual(f.rows.map((r) => [r.code, r.requested, r.suggested, r.over]), [["A1", 50, 52, null]]);
});

test("store type, brand, vendor, search and over-only filters", () => {
  const c = consolidate(items, stores, brandQty, demand, opts);
  assert.deepEqual(filterRequests(c, { ...NO_REQUEST_FILTERS, segment: "Mall" }).stores.map((s) => s.code), ["S1"]);
  assert.equal(filterRequests(c, { ...NO_REQUEST_FILTERS, brand: "Brand B" }).rows.length, 0);
  assert.equal(filterRequests(c, { ...NO_REQUEST_FILTERS, vendor: "Vendor A" }).rows.length, 2);
  assert.deepEqual(filterRequests(c, { ...NO_REQUEST_FILTERS, search: "col-x" }).rows.map((r) => r.code), ["A1"]);
  // A2: S1 asked 10 vs 13 suggested, not over.
  assert.deepEqual(filterRequests(c, { ...NO_REQUEST_FILTERS, overOnly: true }).rows.map((r) => r.code), ["A1"]);
});

test("rows of one collection stay together, items without a collection last", () => {
  const row = (code: string, collection: string, requested: number) => ({ code, name: code, collection, requested }) as RequestRow;
  const sorted = sortByCollection([row("n1", "", 99), row("b1", "B", 1), row("a1", "A", 5), row("a2", "A", 9)]);
  assert.deepEqual(sorted.map((r) => r.code), ["a2", "a1", "b1", "n1"]);
});

test("CSV has a requested and a reason column per store and quotes commas", () => {
  const c = consolidate(items, stores, { ...brandQty }, { S1: { requests: { A1: req(40, "big, new display") }, submittedAt: null } }, opts);
  const csv = requestsCsv(c.rows, c.stores);
  const [head, line] = csv.replace("﻿", "").split("\r\n");
  assert.equal(head, "Brand,Vendor,Collection,Item code,Item,Stores need,From warehouse,Suggested to Commercial,To Commercial,Over by,S1 Mall One,S1 reason");
  assert.equal(line, 'Brand A,Vendor A,COL-X,"=""A1""",Sample,40,0,13,40,27,40,"big, new display"');
});

test("CSV keeps long item codes as text and does not run typed reasons as formulas", () => {
  const long = [item({ code: "16125175867917", qty26: 520 })];
  const c = consolidate(long, stores, brandQty, { S1: { requests: { "16125175867917": req(5, "=HYPERLINK(1)") }, submittedAt: null } }, opts);
  const line = requestsCsv(c.rows, c.stores).split("\r\n")[1];
  assert.ok(line.includes('"=""16125175867917"""'));
  assert.ok(line.endsWith(",'=HYPERLINK(1)"));
});

test("warehouse first: Commercial sees only what the warehouse can't cover", () => {
  // A1 has 100 in stock and half of all stock is in warehouses: 50 in the warehouse.
  const stocked = [item({ code: "A1", qty26: 520, stockQty: 100 }), item({ code: "A2", name: "Other", qty26: 520, stockQty: 1000 })];
  const d: AllDemand = {
    S1: { requests: { A1: req(80), A2: req(30) }, submittedAt: null }, // A2: 500 in the warehouse covers it
    S2: { requests: { A1: req(40) }, submittedAt: null }, // 50 in the warehouse covers it
  };
  const c = consolidate(stocked, stores, brandQty, d, { ...opts, whShare: 0.5 });
  assert.deepEqual(c.rows.map((r) => r.code), ["A1"]);
  assert.deepEqual(c.stores.map((s) => s.code), ["S1"]);
  assert.equal(c.covered, 2);
  const cell = c.rows[0].cells.S1;
  // Needs 80: 50 from the warehouse, 30 to Commercial; suggestion 13 - 50 → 0, so all 30 are over.
  assert.deepEqual([cell.need, cell.fromWarehouse, cell.requested, cell.suggested, cell.over], [80, 50, 30, 0, 30]);
  assert.deepEqual([c.rows[0].need, c.rows[0].fromWarehouse, c.rows[0].requested], [80, 50, 30]);
});
