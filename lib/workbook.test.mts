// Checks reading the multi-brand export (issue #34): the new columns, the
// brand × month sheet, the recent-sales estimate and saving in the browser.
// Made-up sample data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rowsToItems } from "./cover.ts";
import { findCollections } from "./groups.ts";
import { parseBrandMonths, withRecentSales } from "./recent-sales.ts";
import { isoToDate } from "./settings.ts";
import { brandsOf, packItems, readWorkbook, unpackItems } from "./workbook.ts";

const ITEM_HEADER = [
  "Item Code", "Item", "Qty'YTD", "Sales YTD", "STK Qty", "Unit Cost", "Avg. Cost", "TOT GP %(GP+VFP)", "Stock Value",
  "Qty'25", "Qty'24", "Qty'23", "Purchase Qty 26", "Purchase Value 26", "COGS 26", "Vendor",
  "Item Group", "Item Department", "Item Class", "Brand", "VPN", "Purchase 25",
];
const itemRows = [
  ITEM_HEADER,
  ["D-1", "Demo Starlight Ring", 344, 6880, 50, 5, "-", 0.7, 250, 300, 200, 100, 120, 600, 1720, "Demo Vendor 1", "Jewellery", "Rings", "Ring", "Demo Brand A", "DEMO STARLIGHT", 280],
  ["D-2", "Demo Starlight Necklace", 0, 0, 10, "-", "-", "-", 80, 5, 0, 0, "-", 0, 0, "Demo Vendor 2", "Jewellery", "Necklaces", "Necklace", "Demo Brand A", "DEMO STARLIGHT", 0],
  ["D-3", "Demo Bowl Blue", 100, 900, 0, 3, "-", 0.6, 0, 0, 0, 0, "-", 0, 300, "Demo Vendor 2", "Home", "Kitchen", "Bowl", "Demo Brand B", "-", 0],
];
// Brand A sells 12 units a month, except 120 in November (a sales peak).
const monthRows = [
  ["", "Sales Value 2026", "2026", "Sales Qty 2026", "QTY'26", "GP % 2026", "GP'26", "ASP'26", "ASP'26"],
  ["Brand", "Demo Brand A", "Demo Brand B", "Demo Brand A", "Demo Brand B", "Demo Brand A", "Demo Brand B", "Demo Brand A", "Demo Brand B"],
  ["Month", "Demo Brand A", "Demo Brand B", "Demo Brand A", "Demo Brand B", "Demo Brand A", "Demo Brand B", "Demo Brand A", "Demo Brand B"],
  ...["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map((m) => {
    const qtyA = m === "Nov" ? 120 : 12;
    return [m, qtyA * 20, 100, qtyA, 10, 0.7, "-", 20, 10];
  }),
];

test("the multi-brand columns are read; a missing unit cost comes from stock value ÷ qty", () => {
  const items = rowsToItems(itemRows);
  assert.equal(items.length, 3);
  const [a, b] = items;
  assert.equal(a.qty26, 344);
  assert.equal(a.sales26, 6880);
  assert.equal(a.brand, "Demo Brand A");
  assert.equal(a.collection, "DEMO STARLIGHT");
  assert.equal(a.itemGroup, "Jewellery");
  assert.equal(a.department, "Rings");
  assert.equal(a.itemClass, "Ring");
  assert.equal(a.gpPct, 0.7);
  assert.equal(a.cogs26, 1720);
  assert.equal(a.purchaseQty26, 120);
  assert.equal(a.purchaseQty25, 280);
  assert.equal(a.recentSalesEstimated, true);
  assert.equal(b.unitCost, 8); // "-" in the file: 80 ÷ 10
});

test("an older single-vendor file still reads, without estimates", () => {
  const items = rowsToItems([
    ["Item", "Stock Value", "Average Sales Cost 90 Days", "Sales Cost MTD", "Vendor"],
    ["Demo Mug", 100, 90, 7, "Demo Vendor 1"],
  ]);
  assert.equal(items[0].salesCost90, 90);
  assert.equal(items[0].recentSalesEstimated, undefined);
  assert.throws(() => rowsToItems([["Item", "Stock Value"], ["Demo Mug", 1]]), /Missing columns/);
});

test("the brand × month sheet is read per brand and metric; a store sheet is ignored", () => {
  const bm = parseBrandMonths(monthRows)!;
  assert.deepEqual(Object.keys(bm), ["Demo Brand A", "Demo Brand B"]);
  assert.equal(bm["Demo Brand A"].length, 12);
  assert.deepEqual(bm["Demo Brand A"][10], { month: 11, value: 2400, qty: 120, gp: 0.7, asp: 20 });
  assert.equal(bm["Demo Brand B"][0].gp, null); // "-"
  assert.equal(parseBrandMonths([["Unit Code", 2001], ...monthRows]), null);
});

test("recent sales follow the brand's month pattern; without one, sales are even over the year", () => {
  const book = readWorkbook([
    { name: "Items", rows: itemRows },
    { name: "Months", rows: monthRows },
  ]);
  const date = isoToDate("2026-12-10"); // day 344
  const [a, , c] = withRecentSales(book.items, book.brandMonths, date);
  // Brand A: 12/month Jan–Oct and Dec, 120 in Nov → 252 units so far.
  // Last 90 days (12 Sep–10 Dec): 19 Sep days ×12/30 + 12 (Oct) + 120 (Nov) + 12 (Dec 1–10) = 151.6.
  assert.ok(Math.abs(a.salesCost90 - 1720 * (151.6 / 252)) < 0.01);
  assert.ok(Math.abs(a.salesCostMtd - 1720 * (12 / 252)) < 0.01); // December so far
  // Brand B: 10 units every month → 120 so far; last 90 days = 19/30 × 10 + 10 + 10 + 10.
  assert.ok(Math.abs(c.salesCost90 - 300 * ((19 / 30) * 10 + 30) / 120) < 0.01);
  const noPattern = withRecentSales(book.items, null, date)[0];
  assert.ok(Math.abs(noPattern.salesCost90 - 1720 * (90 / 344)) < 0.01);
});

test("the VPN column is the collection; '-' falls back to the item name", () => {
  const items = rowsToItems(itemRows);
  const of = findCollections(items);
  assert.equal(of(items[0]).name, "DEMO STARLIGHT");
  assert.equal(of(items[0]).key, of(items[1]).key); // two vendors, one collection
  assert.notEqual(of(items[2]).name, "-");
});

test("brands A→Z, and items survive saving in the compact form", () => {
  const items = rowsToItems(itemRows);
  assert.deepEqual(brandsOf(items), ["Demo Brand A", "Demo Brand B"]);
  const saved = JSON.parse(JSON.stringify(packItems(items)));
  assert.deepEqual(unpackItems(saved), items);
  assert.deepEqual(unpackItems(JSON.parse(JSON.stringify(items))), items); // older saves
});

test("store units are kept only for stores in the store list", () => {
  const storeList = [["Unit Code", "Unit", "Unit Segment"], [101, "Demo Store 1", "Mall"], [102, "Demo Store 2", "Mall"]];
  const unitRows = [
    ["Unit Code", 101, 102, 999],
    [null, "QTY'26", "QTY'26", "QTY'26"],
    ["Brand", "Demo Brand A", "Demo Brand A", "Demo Brand A"],
    ["Jan", 10, 30, 40],
  ];
  const book = readWorkbook([
    { name: "Items", rows: itemRows },
    { name: "Stores", rows: storeList },
    { name: "Units", rows: unitRows },
  ]);
  assert.deepEqual(book.storeBrandQty, { "101": { "Demo Brand A": 10 }, "102": { "Demo Brand A": 30 } });
});
