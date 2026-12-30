import { test } from "node:test";
import assert from "node:assert/strict";
import { checkUpload, isWarehouse, makeStoreCopy, monthIndex, parseStoreBrandQty, parseStoreMonths, parseStores, storeShares, warehouseShare } from "./stores.ts";
import { packItems, unpackItems } from "./workbook.ts";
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

test("the store copy keeps quantities and vendor, and leaves out costs, sales values and GP", () => {
  const item: Item = {
    code: "C1", name: "Sample", vendor: "Vendor A", brand: "Brand A", collection: "Coll",
    qty23: 1, qty24: 2, qty25: 3, qty26: 4, sales26: 400, stockQty: 9,
    unitCost: 5, stockValue: 45, salesCostMtd: 1, salesCost90: 2, gpPct: 0.7, cogs26: 20,
  };
  const copy = makeStoreCopy([item], [{ code: "101", name: "Store A", segment: "Mall" }]);
  const [back] = unpackItems(copy.items);
  assert.deepEqual(back, {
    code: "C1", name: "Sample", vendor: "Vendor A", brand: "Brand A", collection: "Coll",
    qty23: 1, qty24: 2, qty25: 3, qty26: 4, stockQty: 9,
  });
  assert.equal(copy.stores.length, 1);
});

test("the server builds the store copy itself, so costs never reach a store", () => {
  const item: Item = {
    code: "C1", name: "Sample", vendor: "Vendor A", qty23: 1, qty24: 2, qty25: 3, qty26: 4, sales26: 400,
    stockQty: 9, unitCost: 5, stockValue: 45, salesCostMtd: 1, salesCost90: 2,
  };
  const checked = checkUpload({ items: packItems([item]), brandMonths: null }, [{ code: 101, name: "Store A" }, { name: "no code" }]);
  assert.ok(!("error" in checked));
  const fields = checked.store.items.fields;
  for (const hidden of ["sales26", "unitCost", "stockValue", "salesCostMtd", "salesCost90"]) assert.ok(!fields.includes(hidden), hidden);
  assert.deepEqual(checked.store.stores, [{ code: "101", name: "Store A", segment: "" }]);
});

const COLS = ["code", "name", "vendor", "qty23", "qty24", "qty25", "qty26", "sales26", "stockQty", "unitCost", "stockValue", "salesCostMtd", "salesCost90"];
const row = (code: unknown, name: unknown = "A") => [code, name, "Vendor A", 1, 2, 3, 4, 40, 9, 5, 45, 1, 2];

test("an upload in the wrong shape is refused, with the reason", () => {
  const bad = (full: unknown, stores: unknown = []) => {
    const r = checkUpload(full, stores);
    assert.ok("error" in r, JSON.stringify(full));
  };
  bad(null);
  bad({ items: { fields: COLS, rows: [[...row("C1"), "extra"]] } }); // row length
  bad({ items: { fields: COLS, rows: [row("C1")] } }, "not a list"); // stores
  bad({ items: { fields: [...COLS, "secret"], rows: [[...row("C1"), 1]] } }); // unknown column
  bad({ items: { fields: COLS.slice(1), rows: [row("C1").slice(1)] } }); // no code column
  bad({ items: { fields: ["code", "name"], rows: [["C1", "A"]] } }); // no sales, stock or cost columns
  bad({ items: { fields: COLS, rows: [] } }); // empty: would wipe the data
  bad({ items: { fields: COLS, rows: [row(null)] } }); // item without a code
  bad({ items: { fields: COLS, rows: [row("C1", { nested: true })] } }); // odd cell
  bad({ items: { fields: COLS, rows: [[...row("C1").slice(0, 3), "lots", ...row("C1").slice(4)]] } }); // text quantity
});

test("store codes are cleaned and de-duplicated; brand months keep only well-formed rows", () => {
  const r = checkUpload(
    {
      items: { fields: COLS, rows: [row("C1")] },
      brandMonths: { "Brand A": [{ month: 1, value: 10, qty: 2, gp: 0.5, asp: null }, { month: 13 }, "junk"], "Brand B": "junk" },
    },
    [{ code: 101, name: "Store A" }, { code: "101", name: "Again" }, { code: { x: 1 }, name: "Odd" }, null],
  );
  assert.ok(!("error" in r));
  assert.deepEqual(r.store.stores, [{ code: "101", name: "Store A", segment: "" }]);
  assert.deepEqual(r.full.brandMonths, { "Brand A": [{ month: 1, value: 10, qty: 2, gp: 0.5, asp: null }] });
});

test("reads each store's 2026 units per brand from the monthly unit sheet", () => {
  const rows = [
    ["Unit Code", 101, 101, 101, 101, 102, 102],
    [null, "2026", "2026", "QTY'26", "QTY'26", "2026", "QTY'26"],
    ["Brand", "Brand A", "Brand B", "Brand A", "Brand B", "Brand A", "Brand A"],
    ["Month", "Brand A", "Brand B", "Brand A", "Brand B", "Brand A", "Brand A"],
    ["Jan", 1000, 50, 10, 1, 500, 30],
    ["Feb", 900, "-", 20, "-", 400, 10],
  ];
  const qty = parseStoreBrandQty(rows)!;
  assert.deepEqual(qty, { "101": { "Brand A": 30, "Brand B": 1 }, "102": { "Brand A": 40 } });
  // Store 101 sold 30 of the 70 Brand A units, and all Brand B units.
  assert.deepEqual(storeShares(qty, "101"), { "Brand A": 30 / 70, "Brand B": 1 });
  assert.deepEqual(storeShares(qty, "999"), {});
});

test("the brand × month sheet is not mistaken for the store sheet", () => {
  assert.equal(parseStoreBrandQty([["Brand", "A"], ["Month", "A"], ["Jan", 1]]), null);
});

test("a total column in the monthly unit sheet is not counted as a store", () => {
  const rows = [
    ["Unit Code", 101, 102, "Grand Total"],
    [null, "QTY'26", "QTY'26", "QTY'26"],
    ["Brand", "Brand A", "Brand A", "Brand A"],
    ["Jan", 10, 30, 40],
  ];
  assert.deepEqual(parseStoreBrandQty(rows), { "101": { "Brand A": 10 }, "102": { "Brand A": 30 } });
  assert.equal(storeShares(parseStoreBrandQty(rows)!, "101")["Brand A"], 0.25);
});

test("the warehouse share of stock comes from each unit's stock share", () => {
  const rows = [
    ["Unit Segment", "Unit Code", "Unit", "STK Cont.%"],
    ["WHS", 801, "Warehouse - City", 0.6],
    ["Mall", 101, "Store A", 0.2],
    ["Mall", 802, "Warehouse, Store A", 0.1], // a warehouse by name
    ["Airport", 102, "Store B", 0.1],
  ];
  const stores = parseStores(rows)!;
  assert.equal(stores[0].stockShare, 0.6);
  assert.ok(Math.abs(warehouseShare(stores)! - 0.7) < 1e-9);
  // "Wholesale" is not a warehouse; a "WHS" segment is.
  assert.equal(isWarehouse({ code: "3", name: "Store C", segment: "Wholesale" }), false);
  assert.equal(isWarehouse({ code: "4", name: "Unit D", segment: "WHS - City" }), true);
  // No stock shares in the file: no split.
  assert.equal(warehouseShare([{ code: "1", name: "A", segment: "" }]), null);
});

test("store units per month, with months written as text, real dates or numbers; totals skipped", () => {
  const rows = (jan: unknown, feb: unknown) => [
    ["Unit Code", 101, 101, 102, "Grand Total"],
    [null, "QTY'26", "QTY'26", "QTY'26", "QTY'26"],
    ["Brand", "Brand A", "Brand B", "Brand A", "Brand A"],
    [jan, 10, 1, 30, 41],
    [feb, 20, 2, "-", 22],
  ];
  const expected = { "101": [11, 22, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "102": [30, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
  assert.deepEqual(parseStoreMonths(rows("Jan", "February")), expected);
  assert.deepEqual(parseStoreMonths(rows(new Date(Date.UTC(2026, 0, 1)), new Date(Date.UTC(2026, 1, 1)))), expected);
  assert.deepEqual(parseStoreMonths(rows(1, 2)), expected);
  assert.equal(monthIndex("Total"), -1);
  assert.equal(monthIndex(13), -1);
  assert.equal(parseStoreMonths([["Brand", "A"], ["Jan", 1]]), null);
});

test("the commercial copy keeps the store figures (cleaned); the store copy still has no sales", () => {
  const checked = checkUpload(
    {
      items: { fields: COLS, rows: [row("C1")] },
      brandMonths: null,
      storeBrandQty: { "101": { "Brand A": 10, "Brand B": "x" }, "102": "bad" },
      storeMonths: { "101": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], "102": [1, 2] },
    },
    [{ code: 101, name: "Store A", segment: "Mall", sales26: 500, stockShare: 0.1 }],
  );
  assert.ok(!("error" in checked));
  assert.deepEqual(checked.full.stores, [{ code: "101", name: "Store A", segment: "Mall", sales26: 500, stockShare: 0.1 }]);
  assert.deepEqual(checked.full.storeBrandQty, { "101": { "Brand A": 10 } });
  assert.deepEqual(checked.full.storeMonths, { "101": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] });
  assert.deepEqual(checked.store.stores, [{ code: "101", name: "Store A", segment: "Mall" }]);
});

test("a store's view has no costs or other stores' figures, and gives the same share and warehouse split", async () => {
  const { makeStoreView } = await import("./stores.ts");
  const { packItems } = await import("./workbook.ts");
  const { DEFAULT_APP_SETTINGS } = await import("./settings.ts");
  const items = [{ code: "A1", name: "Sample", vendor: "V", brand: "Brand A", qty23: 1, qty24: 2, qty25: 3, qty26: 4, sales26: 987, stockQty: 6, unitCost: 654, stockValue: 321, salesCostMtd: 0, salesCost90: 0 }];
  const stores = [
    { code: "101", name: "Mine", segment: "Mall", sales26: 555, stockShare: 0.2 },
    { code: "102", name: "Rival", segment: "Mall", sales26: 777, stockShare: 0.2 },
    { code: "900", name: "Warehouse", segment: "WH", stockShare: 0.6 },
  ];
  const storeBrandQty = { "101": { "Brand A": 10 }, "102": { "Brand A": 25 }, "900": { "Brand A": 5 } };
  const brandMonths = { "Brand A": [{ month: 1, qty: 40, value: 4321, gp: 0.7, asp: 99 }] };
  const view = makeStoreView({ items: packItems(items), brandMonths, stores, storeBrandQty, storeMonths: null }, "101", { ...DEFAULT_APP_SETTINGS, growthPct: 10 });
  assert.deepEqual(view.stores, [{ code: "101", name: "Mine", segment: "Mall" }]);
  assert.deepEqual(storeShares(view.storeBrandQty!, "101"), storeShares(storeBrandQty, "101"));
  assert.equal(view.whShare, warehouseShare(stores));
  assert.equal(view.planning.growthPct, 10);
  for (const secret of ["Rival", "102", "654", "321", "987", "4321", "555", "777", "0.7"]) assert.ok(!JSON.stringify(view).includes(secret), secret);
});
