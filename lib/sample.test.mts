// Checks the committed made-up sample file (public/sample) that the live site
// shows before anyone uploads their own Excel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readSheet } from "read-excel-file/node";
import { rowsToItems } from "./cover.ts";
import { DEFAULT_APP_SETTINGS } from "./settings.ts";
import { rankItems, summariseVendors } from "./vendors.ts";

const file = readFileSync(new URL("../public/sample/sample-sales-stock.xlsx", import.meta.url));
const items = rowsToItems((await readSheet(file)) as unknown[][]);

test("the sample file reads like the real export", () => {
  assert.ok(items.length > 200);
  assert.ok(items.every((i) => i.code && i.name && i.vendor));
});

test("the sample only contains made-up 'Demo' vendors and items", () => {
  assert.ok(items.every((i) => i.vendor.startsWith("Demo Vendor ")));
  assert.ok(items.every((i) => i.name.startsWith("Demo ") && i.code.startsWith("DEMO-")));
});

test("the sample shows every situation on the dashboard", () => {
  const { vendors, totals } = summariseVendors(items, DEFAULT_APP_SETTINGS, "2026-12-07");
  const groups = new Set(vendors.flatMap((v) => rankItems(v.items, 13).map((r) => r.group)));
  for (const g of ["order-now", "order-by", "ok", "liquidate"]) assert.ok(groups.has(g as never), `missing ${g}`);
  assert.ok(totals.outOfStock > 0);
  assert.ok(totals.salesAtRisk > 0);
  assert.ok(items.some((i) => i.qty26 > 0 && !i.qty25 && !i.qty24), "no new items");
});
