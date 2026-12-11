import { test } from "node:test";
import assert from "node:assert/strict";
import { makeStoreCopy, parseStores } from "./stores.ts";
import { unpackItems } from "./workbook.ts";
import type { Item } from "./cover.ts";

test("reads the stores from the unit-wise sheet, once each", () => {
  const rows = [
    ["Unit Segment", "Unit Code", "Unit", "Sales Cont.%"],
    ["Mall", 101, "Store A - City", 0.1],
    ["Airport", "102", "Store B - Airport", 0.05],
    ["Mall", 101, "Store A - City", 0.1],
    [null, null, null, null],
  ];
  assert.deepEqual(parseStores(rows), [
    { code: "101", name: "Store A - City", segment: "Mall" },
    { code: "102", name: "Store B - Airport", segment: "Airport" },
  ]);
});

test("a sheet without a Unit Code column is not the store sheet", () => {
  assert.equal(parseStores([["Brand", "Sales"], ["A", 1]]), null);
});

test("the store copy leaves out costs, sales values, GP and vendor", () => {
  const item: Item = {
    code: "C1", name: "Sample", vendor: "Vendor A", brand: "Brand A", collection: "Coll",
    qty23: 1, qty24: 2, qty25: 3, qty26: 4, sales26: 400, stockQty: 9,
    unitCost: 5, stockValue: 45, salesCostMtd: 1, salesCost90: 2, gpPct: 0.7, cogs26: 20,
  };
  const copy = makeStoreCopy([item], [{ code: "101", name: "Store A", segment: "Mall" }]);
  const [back] = unpackItems(copy.items);
  assert.deepEqual(back, {
    code: "C1", name: "Sample", brand: "Brand A", collection: "Coll",
    qty23: 1, qty24: 2, qty25: 3, qty26: 4, stockQty: 9,
  });
  assert.equal(copy.stores.length, 1);
});
