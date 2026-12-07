// Checks the draft order and Excel export against issue #7's acceptance criteria.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readSheet } from "read-excel-file/node";
import { dayOfYear, type Item } from "./cover.ts";
import { DEFAULT_APP_SETTINGS } from "./settings.ts";
import { rankItems, summariseVendors } from "./vendors.ts";
import {
  addWeeks,
  buildOrder,
  orderFileName,
  orderSheetRows,
  orderTotal,
  parseOrders,
  parseQty,
  prefillLines,
} from "./orders.ts";
import { buildXlsx, columnName } from "./xlsx.ts";

const DATE = "2026-12-07";
const DAYS = dayOfYear(new Date(Date.UTC(2026, 11, 7)));

// Made-up item selling `perWeek` units a week (0% growth), cost 5.
function item(name: string, perWeek: number, stockQty: number, over: Partial<Item> = {}): Item {
  const qty26 = (perWeek * 52 * DAYS) / 365;
  return {
    code: `C-${name}`, name, vendor: "Vendor A",
    qty23: 0, qty24: 0, qty25: 0, qty26, sales26: qty26 * 20,
    stockQty, unitCost: 5, stockValue: stockQty * 5, salesCostMtd: 0, salesCost90: perWeek > 0 ? 100 : 0,
    ...over,
  };
}

const ranked = rankItems(
  summariseVendors(
    [
      item("now", 10, 50), // 5 wks left → order now, qty 370
      item("in 2 wks", 10, 310), // order in 2 wks → prefilled, qty 110
      item("in 9 wks", 10, 380), // order in 9 wks → not prefilled
      item("liquidate", 0, 80, { salesCost90: 0 }),
    ],
    DEFAULT_APP_SETTINGS,
    DATE,
  ).vendors[0].items,
);

test("a new draft has every ORDER NOW item plus items to order within 4 weeks", () => {
  const lines = Object.values(prefillLines(ranked));
  assert.deepEqual(
    lines.map((l) => [l.name, l.qty]),
    [["now", 370], ["in 2 wks", 110]],
  );
  assert.equal(orderTotal(lines), (370 + 110) * 5);
});

test("typed quantities must be whole numbers above 0", () => {
  assert.equal(parseQty("120"), 120);
  assert.equal(parseQty(" 1,200 "), 1200);
  for (const bad of ["", "0", "-5", "1.5", "abc"]) assert.equal(parseQty(bad), null);
});

test("confirmed order: ETA = placed date + the vendor's lead time", () => {
  const order = buildOrder("Vendor A", prefillLines(ranked), DATE, 19, "o1");
  assert.equal(order.eta, "2027-04-19"); // 7 Dec 2026 + 133 days
  assert.equal(order.status, "open");
  assert.equal(order.lines.length, 2);
  assert.equal(addWeeks("2026-12-07", 17), "2027-04-05");
});

test("file name is the vendor name and the date, safe for any computer", () => {
  assert.equal(orderFileName("Vendor A", DATE), "Vendor A 2026-12-07.xlsx");
  assert.equal(orderFileName('A/B: "C"', DATE), "A B C 2026-12-07.xlsx");
});

test("Excel export has the columns Item Code, Item, Qty, Unit Cost, Value and a total", async () => {
  const lines = Object.values(prefillLines(ranked));
  const file = buildXlsx(orderSheetRows(lines), "Vendor A");
  const rows = await readSheet(Buffer.from(file));
  assert.deepEqual(rows[0], ["Item Code", "Item", "Qty", "Unit Cost", "Value"]);
  assert.deepEqual(rows[1], ["C-now", "now", 370, 5, 1850]);
  assert.deepEqual(rows[2], ["C-in 2 wks", "in 2 wks", 110, 5, 550]);
  assert.deepEqual(rows[3], [null, "Total", 480, null, 2400]);
});

test("Excel export keeps special characters in names", async () => {
  const file = buildXlsx([["Item"], ['Bag <XL> & "Co" (خ)']]);
  const rows = await readSheet(Buffer.from(file));
  assert.equal(rows[1][0], 'Bag <XL> & "Co" (خ)');
});

test("column letters", () => {
  assert.deepEqual([0, 4, 25, 26, 27].map(columnName), ["A", "E", "Z", "AA", "AB"]);
});

test("saved orders: broken orders and lines are dropped", () => {
  const good = buildOrder("Vendor A", prefillLines(ranked), DATE, 19, "o1");
  const parsed = parseOrders([good, "abc", { ...good, id: 3 }, { ...good, lines: [{ ...good.lines[0], qty: "x" }] }]);
  assert.deepEqual(parsed, [good]);
  assert.deepEqual(parseOrders({ not: "a list" }), []);
});
