// Checks the committed made-up sample file (public/sample) that the live site
// shows before anyone uploads their own Excel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import readXlsxFile from "read-excel-file/node";
import { withRecentSales } from "./recent-sales.ts";
import { DEFAULT_APP_SETTINGS, isoToDate } from "./settings.ts";
import { rankItems, summariseVendors } from "./vendors.ts";
import { brandsOf, readWorkbook } from "./workbook.ts";

// The sample is an export "as of" 10 Dec 2026, in the multi-brand layout (issue #34).
const DATA_DATE = "2026-12-10";
const file = readFileSync(new URL("../public/sample/sample-sales-stock.xlsx", import.meta.url));
const book = readWorkbook((await readXlsxFile(file)).map((s) => ({ name: s.sheet, rows: s.data as unknown[][] })));
const items = withRecentSales(book.items, book.brandMonths, isoToDate(DATA_DATE));

test("the sample file reads like the real export", () => {
  assert.ok(items.length > 200);
  assert.ok(items.every((i) => i.code && i.name && i.vendor));
});

test("the sample has made-up brands, collections and a brand month sheet", () => {
  assert.deepEqual(brandsOf(items), ["Demo Brand Alpha", "Demo Brand Beta", "Demo Brand Gamma"]);
  assert.ok(items.some((i) => i.collection === "-") && items.some((i) => i.collection?.startsWith("DEMO ")));
  assert.ok(items.every((i) => i.recentSalesEstimated));
  assert.equal(Object.keys(book.brandMonths ?? {}).length, 3);
  assert.equal(book.brandMonths!["Demo Brand Alpha"].length, 12);
});

test("the sample only contains made-up 'Demo' vendors and items", () => {
  assert.ok(items.every((i) => i.vendor.startsWith("Demo Vendor ")));
  assert.ok(items.every((i) => i.name.startsWith("Demo ") && i.code.startsWith("DEMO-")));
});

test("the sample shows every situation on the dashboard", () => {
  const { vendors, totals } = summariseVendors(items, DEFAULT_APP_SETTINGS, DATA_DATE);
  const groups = new Set(vendors.flatMap((v) => rankItems(v.items, 13).map((r) => r.group)));
  for (const g of ["order-now", "order-by", "ok", "liquidate"]) assert.ok(groups.has(g as never), `missing ${g}`);
  assert.ok(totals.outOfStock > 0);
  assert.ok(totals.salesAtRisk > 0);
  assert.ok(items.some((i) => i.qty26 > 0 && !i.qty25 && !i.qty24), "no new items");
});
