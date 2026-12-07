// Checks the draft order and Excel export against issue #7's acceptance criteria.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readSheet } from "read-excel-file/node";
import { dayOfYear, type Item } from "./cover.ts";
import { DEFAULT_APP_SETTINGS } from "./settings.ts";
import { openOrdersFor, rankItems, summariseVendors } from "./vendors.ts";
import {
  addWeeks,
  daysOverdue,
  buildOrder,
  orderFileName,
  orderSheetRows,
  lineId,
  lineValue,
  matchOpenOrders,
  orderTotal,
  parseOrders,
  parseQty,
  prefillLines,
  withStatus,
} from "./orders.ts";
import { buildXlsx, columnName, safeSheetName } from "./xlsx.ts";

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

test("each row adds up from the unit cost shown, and the total is the sum of the rows", () => {
  const lines = [
    { code: "A", name: "a", qty: 1000, unitCost: 0.125 },
    { code: "B", name: "b", qty: 3, unitCost: 1.005 },
    { code: "C", name: "c", qty: 7, unitCost: 2.3333 },
  ];
  const rows = orderSheetRows(lines);
  for (const row of rows.slice(1, -1)) {
    const [, , qty, unit, value] = row as [string, string, number, number, number];
    assert.equal(value, Math.round(qty * unit * 100) / 100);
  }
  assert.equal(rows[1][3], 0.13);
  assert.equal(rows[1][4], 130);
  const sum = rows.slice(1, -1).reduce((t, r) => t + (r[4] as number), 0);
  assert.equal(rows.at(-1)![4], Math.round(sum * 100) / 100);
  assert.equal(lineValue(lines[0]), 130);
});

test("Excel money columns get a two-decimal format; the header is bold", async () => {
  const { unzipSync, strFromU8 } = await import("fflate");
  const file = buildXlsx(orderSheetRows([{ code: "A", name: "a", qty: 2, unitCost: 5 }]), "V", { moneyColumns: [3, 4] });
  const sheet = strFromU8(unzipSync(file)["xl/worksheets/sheet1.xml"]);
  assert.match(sheet, /<c r="A1" t="inlineStr" s="1">/);
  assert.match(sheet, /<c r="D2" s="2"><v>5<\/v><\/c>/);
  assert.match(sheet, /<c r="C2"><v>2<\/v><\/c>/);
});

test("sheet names follow Excel's rules", () => {
  assert.equal(safeSheetName("Vendor A"), "Vendor A");
  assert.equal(safeSheetName("'Quoted' Co'"), "Quoted' Co");
  assert.equal(safeSheetName("A/B:C*D?"), "A B C D");
  assert.equal(safeSheetName("x".repeat(40)).length, 31);
  assert.equal(Array.from(safeSheetName("😀".repeat(40))).length, 31); // no half emoji
  assert.equal(safeSheetName("'''"), "Sheet1");
});

// ---------- issue #8: open orders ----------

/** Open orders per row key, when every line's row still exists. */
const onOrderByKey = (orders: Parameters<typeof matchOpenOrders>[1]) =>
  matchOpenOrders(
    orders.flatMap((o) => o.lines.map((l) => ({ key: l.key, code: "", vendor: o.vendor, name: l.name }))),
    orders,
  ).onOrder;

const openOrder = (id: string, eta: string, qty: number, status: "open" | "received" = "open") => ({
  id, vendor: "Vendor A", placedDate: "2026-12-07", leadTimeWeeks: 19, eta, status,
  lines: [{ key: "k-now", code: "C-now", name: "now", qty, unitCost: 5 }],
});

test("open orders add up per item, with the earliest ETA; received orders don't count", () => {
  const m = onOrderByKey([
    openOrder("o1", "2027-04-19", 100),
    openOrder("o2", "2027-03-01", 50),
    openOrder("o3", "2027-01-01", 999, "received"),
  ]);
  assert.deepEqual(m.get("k-now"), {
    qty: 150,
    eta: "2027-03-01",
    arrivals: [
      { qty: 100, eta: "2027-04-19" },
      { qty: 50, eta: "2027-03-01" },
    ],
  });
});

test("on-order quantity changes cover, last order date and suggested qty", () => {
  const items = [item("now", 10, 50)]; // 5 wks of stock, suggested 370
  const key = summariseVendors(items, DEFAULT_APP_SETTINGS, DATE).vendors[0].items[0].key;
  const before = summariseVendors(items, DEFAULT_APP_SETTINGS, DATE).vendors[0];
  const after = summariseVendors(items, DEFAULT_APP_SETTINGS, DATE, new Map([[key, { qty: 300, eta: "2027-04-19" }]])).vendors[0];
  assert.equal(before.items[0].plan.suggestedQty, 370);
  assert.equal(after.items[0].plan.suggestedQty, 70); // 420 − 50 − 300
  assert.equal(after.items[0].plan.weeksLeft, 35); // (50 + 300) ÷ 10
  assert.equal(after.items[0].plan.action, "Order by"); // no longer late
  assert.equal(after.urgent, 0);
  assert.deepEqual(after.items[0].onOrder, { qty: 300, eta: "2027-04-19" });
});

test("orders past their ETA and not received are overdue", () => {
  assert.equal(daysOverdue(openOrder("o1", "2026-12-01", 1), "2026-12-07"), 6);
  assert.equal(daysOverdue(openOrder("o1", "2026-12-07", 1), "2026-12-07"), 0);
  assert.equal(daysOverdue(openOrder("o1", "2026-12-01", 1, "received"), "2026-12-07"), 0);
});

test("mark received (and undo) changes only that order", () => {
  const orders = [openOrder("o1", "2027-01-01", 10), openOrder("o2", "2027-02-01", 20)];
  const received = withStatus(orders, "o1", "received", "2026-12-07");
  assert.equal(received[0].status, "received");
  assert.equal(received[0].receivedDate, "2026-12-07");
  assert.equal(received[1].status, "open");
  assert.equal(onOrderByKey(received).get("k-now")!.qty, 20);
  const undone = withStatus(received, "o1", "open", "2026-12-08");
  assert.equal(undone[0].status, "open");
  assert.equal(undone[0].receivedDate, undefined);
});

test("received date survives saving and loading", () => {
  const saved = JSON.parse(JSON.stringify(withStatus([openOrder("o1", "2027-01-01", 10)], "o1", "received", "2026-12-07")));
  assert.equal(parseOrders(saved)[0].receivedDate, "2026-12-07");
});

test("overdue days are right across the new year", () => {
  assert.equal(daysOverdue(openOrder("o1", "2026-12-30", 1), "2027-01-02"), 3);
  assert.equal(daysOverdue(openOrder("o1", "2027-02-27", 1), "2027-03-01"), 2);
});

test("an order still counts after the item or vendor is renamed (matched by item code)", () => {
  const order = { ...openOrder("o1", "2027-04-19", 100), lines: [{ key: "Old vendor\u0000C-1\u0000Old name", code: "C-1", name: "Old name", qty: 100, unitCost: 5 }] };
  // Item renamed (same vendor) or vendor renamed (same item name): still matched by code.
  const renamedItem = matchOpenOrders([{ key: "Vendor A\u0000C-1\u0000New name", code: "C-1", vendor: "Vendor A", name: "New name" }], [order]);
  assert.equal(renamedItem.onOrder.get("Vendor A\u0000C-1\u0000New name")!.qty, 100);
  assert.equal(renamedItem.unmatched.size, 0);
  const renamedVendor = matchOpenOrders([{ key: "New vendor\u0000C-1\u0000Old name", code: "C-1", vendor: "New vendor", name: "Old name" }], [order]);
  assert.equal(renamedVendor.onOrder.get("New vendor\u0000C-1\u0000Old name")!.qty, 100);
});

test("order lines that match no item are reported, not silently dropped", () => {
  const order = { ...openOrder("o1", "2027-04-19", 100), lines: [{ key: "gone", code: "", name: "Gone", qty: 100, unitCost: 5 }] };
  const { onOrder, unmatched } = matchOpenOrders([{ key: "other", code: "C-2", vendor: "Vendor A", name: "Other" }], [order]);
  assert.equal(onOrder.size, 0);
  assert.deepEqual([...unmatched], [lineId("o1", "gone")]);
});

test("summariseVendors counts an order placed before a rename", () => {
  const items = [item("now", 10, 50)];
  const order = { ...openOrder("o1", "2027-04-19", 300), lines: [{ key: "old key", code: "C-now", name: "old name", qty: 300, unitCost: 5 }] };
  const { onOrder } = openOrdersFor(items, [order]);
  const v = summariseVendors(items, DEFAULT_APP_SETTINGS, DATE, onOrder).vendors[0];
  assert.equal(v.items[0].plan.suggestedQty, 70); // 420 − 50 − 300
});

test("the item-code match is never used when it could pick the wrong item", () => {
  const line = (key: string, code: string, name: string, qty: number) => ({ key, code, name, qty, unitCost: 5 });
  // A different vendor's item with the same code: not matched, flagged instead.
  const fromA = { ...openOrder("oA", "2027-04-19", 100), vendor: "Vendor A", lines: [line("A\u0000100\u0000Gone item", "100", "Gone item", 100)] };
  const otherVendor = matchOpenOrders([{ key: "B\u0000100\u0000Other item", code: "100", vendor: "Vendor B", name: "Other item" }], [fromA]);
  assert.equal(otherVendor.onOrder.size, 0);
  assert.equal(otherVendor.unmatched.size, 1);

  // Two items share code C-5 and "Widget blue" was renamed: its order is not moved to "Widget red".
  const rows = [
    { key: "A\u0000C-5\u0000Widget red", code: "C-5", vendor: "Vendor A", name: "Widget red" },
    { key: "A\u0000C-5\u0000Widget navy", code: "C-5", vendor: "Vendor A", name: "Widget navy" },
  ];
  const order = {
    ...openOrder("o2", "2027-04-19", 0),
    vendor: "Vendor A",
    lines: [line("A\u0000C-5\u0000Widget red", "C-5", "Widget red", 10), line("A\u0000C-5\u0000Widget blue", "C-5", "Widget blue", 20)],
  };
  const shared = matchOpenOrders(rows, [order]);
  assert.equal(shared.onOrder.get("A\u0000C-5\u0000Widget red")!.qty, 10); // only its own line
  assert.equal(shared.onOrder.has("A\u0000C-5\u0000Widget navy"), false);
  assert.deepEqual([...shared.unmatched], [lineId("o2", "A\u0000C-5\u0000Widget blue")]);
});
