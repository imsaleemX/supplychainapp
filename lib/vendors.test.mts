// Checks the vendor summary against issue #3's acceptance criteria.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dayOfYear, type Item } from "./cover.ts";
import { DEFAULT_APP_SETTINGS } from "./settings.ts";
import { GROUP_ORDER, isListView, listFor, needsAction, rankItems, rowKeys, summariseVendors } from "./vendors.ts";

const DATE = "2026-12-07";
const DAYS = dayOfYear(new Date(Date.UTC(2026, 11, 7)));

// Made-up item selling `perWeek` units a week (one year of history, 0% growth), price 20, cost 5.
function item(vendor: string, perWeek: number, stockQty: number, over: Partial<Item> = {}): Item {
  const qty26 = (perWeek * 52 * DAYS) / 365;
  return {
    code: `${vendor}-${perWeek}-${stockQty}`,
    name: "Sample",
    vendor,
    qty23: 0,
    qty24: 0,
    qty25: 0,
    qty26,
    sales26: qty26 * 20,
    stockQty,
    unitCost: 5,
    stockValue: stockQty * 5,
    salesCostMtd: 0,
    salesCost90: perWeek > 0 ? 100 : 0,
    ...over,
  };
}

// Lead 19 + safety 10 = order when stock falls to 29 weeks.
const items: Item[] = [
  item("Vendor Urgent", 10, 0), // out of stock → order now, 19 wks lost
  item("Vendor Urgent", 10, 50), // 5 wks left → order now, 14 wks lost
  item("Vendor Soon", 10, 310), // 31 wks left → order in 2 weeks
  item("Vendor Ok", 10, 1000), // 100 wks left
  item("Vendor Ok", 0, 80, { salesCost90: 0 }), // liquidate, not counted
  item("Vendor Small risk", 1, 0), // out of stock, small sales
];

const { vendors, totals } = summariseVendors(items, DEFAULT_APP_SETTINGS, DATE);
const byName = Object.fromEntries(vendors.map((v) => [v.name, v]));

test("vendors are sorted by urgent items, then sales at risk", () => {
  assert.deepEqual(
    vendors.map((v) => v.name),
    ["Vendor Urgent", "Vendor Small risk", "Vendor Soon", "Vendor Ok"],
  );
});

test("health dot: red = urgent, amber = order within the order cover weeks, grey = ok", () => {
  assert.equal(byName["Vendor Urgent"].health, "urgent");
  assert.equal(byName["Vendor Small risk"].health, "urgent");
  assert.equal(byName["Vendor Soon"].health, "soon");
  assert.equal(byName["Vendor Ok"].health, "ok");
});

test("urgent count per vendor = items past their last order date", () => {
  assert.equal(byName["Vendor Urgent"].urgent, 2);
  assert.equal(byName["Vendor Soon"].urgent, 0);
});

test("totals: sales at risk, out of stock still selling, order now, order value", () => {
  // Sales at risk: (19 + 14) wks × 10/wk × 20 + 19 wks × 1/wk × 20
  assert.ok(Math.abs(totals.salesAtRisk - (33 * 10 * 20 + 19 * 20)) < 1e-6);
  assert.equal(totals.outOfStock, 2);
  assert.equal(totals.orderNow, 3);
  // Order qty = weekly × 42 − stock: 420 + 370 + 42, at cost 5
  assert.equal(totals.orderValue, (420 + 370 + 42) * 5);
});

test("a vendor's country sets its lead time", () => {
  const s = { ...DEFAULT_APP_SETTINGS, vendorCountry: { "Vendor Soon": "Local" as const } };
  const v = summariseVendors(items, s, DATE).vendors.find((x) => x.name === "Vendor Soon")!;
  assert.equal(v.leadTimeWeeks, 2);
  assert.equal(v.health, "ok"); // 31 wks of stock is plenty with a 2-week lead time
});

// ---------- issue #4: ranking a vendor's items ----------

test("items are ranked: order now (most at risk) → order by (soonest) → ok → liquidate → no demand", () => {
  const mix: Item[] = [
    item("V", 2, 1000, { name: "ok slow" }), // 500 wks → ok
    item("V", 0, 80, { name: "liquidate", salesCost90: 0 }),
    item("V", 10, 380, { name: "order by later" }), // 38 wks → order in 9 wks
    item("V", 10, 0, { name: "order now big" }), // 19 wks lost × 10/wk
    item("V", 0, 0, { name: "no demand", salesCost90: 100 }), // sold recently, none this year: no demand, still shown
    item("V", 10, 310, { name: "order by soon" }), // 31 wks → order in 2 wks
    item("V", 2, 0, { name: "order now small" }), // 19 wks lost × 2/wk
    item("V", 20, 10000, { name: "ok fast" }), // 500 wks → ok
  ];
  const ranked = rankItems(summariseVendors(mix, DEFAULT_APP_SETTINGS, DATE).vendors[0].items);
  assert.deepEqual(
    ranked.map((r) => r.item.name),
    ["order now big", "order now small", "order by soon", "order by later", "ok fast", "ok slow", "liquidate", "no demand"],
  );
  assert.deepEqual(
    ranked.map((r) => r.group),
    ["order-now", "order-now", "order-by", "order-by", "ok", "ok", "liquidate", "no-demand"],
  );
});

test("last order date more than 13 weeks away counts as ok", () => {
  const ranked = rankItems(
    summariseVendors([item("V", 10, 420), item("V", 10, 430)], DEFAULT_APP_SETTINGS, DATE).vendors[0].items,
  );
  // 42 wks of stock → order in 13 wks (still "order by"); 43 wks → 14 wks → ok
  assert.deepEqual(ranked.map((r) => r.group), ["order-by", "ok"]);
});

test("fast sellers (★) are the top 20% by weekly demand among items that sold in 90 days", () => {
  const mix = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((w) => item("V", w, 5000, { name: `w${w}` }));
  mix.push(item("V", 50, 100, { name: "no recent sales", salesCost90: 0 }));
  const ranked = rankItems(summariseVendors(mix, DEFAULT_APP_SETTINGS, DATE).vendors[0].items);
  const stars = ranked.filter((r) => r.fastSeller).map((r) => r.item.name).sort();
  assert.deepEqual(stars, ["w10", "w9"]);
});

test("a vendor with one selling item marks it as a fast seller", () => {
  const ranked = rankItems(summariseVendors([item("V", 3, 0)], DEFAULT_APP_SETTINGS, DATE).vendors[0].items);
  assert.equal(ranked[0].fastSeller, true);
});

test("needs action = order now, order by, liquidate", () => {
  assert.deepEqual(
    GROUP_ORDER.filter(needsAction),
    ["order-now", "order-by", "liquidate"],
  );
});

test("the ok cut-off follows the order cover setting", () => {
  // 38 wks of stock → last order date in 9 wks: "order by" with 13 wks cover, "ok" with 8
  const items = summariseVendors([item("V", 10, 380)], DEFAULT_APP_SETTINGS, DATE).vendors[0].items;
  assert.equal(rankItems(items, 13)[0].group, "order-by");
  assert.equal(rankItems(items, 8)[0].group, "ok");
});

test("every row has a unique key, even with no item codes or duplicate rows", () => {
  const noCodes = [item("V", 5, 10, { code: "", name: "A" }), item("V", 6, 10, { code: "", name: "B" }), item("V", 5, 10, { code: "", name: "A" })];
  const keys = summariseVendors(noCodes, DEFAULT_APP_SETTINGS, DATE).vendors[0].items.map((x) => x.key);
  assert.equal(new Set(keys).size, 3);
});

test("row keys stay the same when settings change", () => {
  const keysWith = (orderCoverWeeks: number) =>
    summariseVendors(items, { ...DEFAULT_APP_SETTINGS, orderCoverWeeks }, DATE).vendors.flatMap((v) => v.items.map((x) => x.key)).sort();
  assert.deepEqual(keysWith(13), keysWith(8));
});

test("'order soon' in the vendor list uses the order cover weeks, like the vendor page", () => {
  // 38 wks of stock → last order date in 9 wks
  const one = [item("V", 10, 380)];
  assert.equal(summariseVendors(one, { ...DEFAULT_APP_SETTINGS, orderCoverWeeks: 13 }, DATE).vendors[0].soon, 1);
  assert.equal(summariseVendors(one, { ...DEFAULT_APP_SETTINGS, orderCoverWeeks: 8 }, DATE).vendors[0].health, "ok");
});

// ---------- clickable dashboard numbers ----------

test("each dashboard list holds exactly the items its number counts", () => {
  const { vendors: vs, totals: t } = summariseVendors(items, DEFAULT_APP_SETTINGS, DATE);
  const all = vs.flatMap((v) => rankItems(v.items, 13));
  assert.equal(listFor("out-of-stock", all).length, t.outOfStock);
  assert.equal(listFor("order-now", all).length, t.orderNow);
  const risk = listFor("sales-at-risk", all).reduce((s, r) => s + r.plan.salesAtRisk, 0);
  assert.ok(Math.abs(risk - t.salesAtRisk) < 1e-6);
  const value = listFor("order-value", all).reduce((s, r) => s + r.plan.suggestedValue, 0);
  assert.ok(Math.abs(value - t.orderValue) < 1e-6);
});

test("dashboard lists are sorted: biggest sales at risk first; order soon by date", () => {
  const all = summariseVendors(items, DEFAULT_APP_SETTINGS, DATE).vendors.flatMap((v) => rankItems(v.items, 13));
  const risks = listFor("order-now", all).map((r) => r.plan.salesAtRisk);
  assert.deepEqual(risks, [...risks].sort((a, b) => b - a));
  assert.ok(isListView("out-of-stock"));
  assert.ok(!isListView("nonsense"));
  for (const builtIn of ["toString", "constructor", "__proto__", "hasOwnProperty"]) {
    assert.ok(!isListView(builtIn), builtIn);
  }
});

test("items with no stock and no sales are hidden, without shifting other row keys", () => {
  const list: Item[] = [
    item("V", 0, 0, { code: "E", name: "Empty", salesCost90: 0 }), // no stock, no sales → hidden
    item("V", 0, -3, { code: "N", name: "Negative empty", salesCost90: 0 }), // negative stock, no sales → hidden
    item("V", 0, 40, { code: "L", name: "Liquidate", salesCost90: 0 }), // stock but no sales → kept
    item("V", 5, 0, { code: "S", name: "Selling, out of stock" }), // sales but no stock → kept
  ];
  const v = summariseVendors(list, DEFAULT_APP_SETTINGS, DATE).vendors[0];
  assert.deepEqual(v.items.map((x) => x.item.name), ["Liquidate", "Selling, out of stock"]);
  // Keys are the same as for the full list, so open orders still match.
  const keys = rowKeys(list);
  assert.deepEqual(v.items.map((x) => x.key), [keys[2], keys[3]]);
});

test("open to buy and markdown add up across items, and their lists match the totals", () => {
  const list: Item[] = [
    item("V", 10, 50), // needs 360, has 50 → OTB +310
    item("V", 10, 500), // has 140 too many → markdown 140
    item("V", 0, 80, { salesCost90: 0 }), // nothing sells → markdown 80
  ];
  const { vendors: vs, totals: t } = summariseVendors(list, DEFAULT_APP_SETTINGS, DATE);
  assert.equal(t.otbCost, 310 * 5); // only items that still need buying
  assert.equal(t.markdownQty, 140 + 80);
  const all = vs.flatMap((v) => rankItems(v.items, 13));
  assert.equal(listFor("otb", all).length, 1);
  assert.deepEqual(listFor("markdown", all).map((r) => r.otb.markdownQty), [140, 80]);
});
