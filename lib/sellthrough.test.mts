// Checks sell-through bands and the vendor-wise summary.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Item } from "./cover.ts";
import { bandOf, inBand, totalSellThrough, vendorSellThrough } from "./sellthrough.ts";

const item = (vendor: string, qty26: number, stockQty: number) => ({ vendor, qty26, stockQty }) as Item;

test("bands: high 70%+, medium 30–70%, low under 30%", () => {
  assert.equal(bandOf(0.7), "high");
  assert.equal(bandOf(0.69), "medium");
  assert.equal(bandOf(0.3), "medium");
  assert.equal(bandOf(0.29), "low");
  assert.equal(bandOf(null), null);
  assert.equal(inBand(0.1, "all"), true);
  assert.equal(inBand(null, "low"), false);
});

test("vendor summary: totals, sell-through of the totals and band counts", () => {
  const rows = vendorSellThrough([
    item("A", 80, 20), // 80% high
    item("A", 10, 90), // 10% low
    item("B", 50, 50), // 50% medium
    item("B", 0, -5), // nothing to sell: counted as an item, in no band
  ]);
  const a = rows.find((r) => r.vendor === "A")!;
  assert.deepEqual(a, { vendor: "A", items: 2, sold: 90, stock: 110, sellThrough: 90 / 200, high: 1, medium: 0, low: 1 });
  const b = rows.find((r) => r.vendor === "B")!;
  assert.equal(b.sellThrough, 0.5);
  assert.deepEqual([b.high, b.medium, b.low], [0, 1, 0]);
});

test("overall sell-through is total sold ÷ (total sold + total stock), not an average of percentages", () => {
  const t = totalSellThrough([item("A", 90, 10), item("A", 1, 99)]);
  assert.equal(t.sellThrough, 91 / 200); // the average of 90% and 1% would wrongly be 45.5%
});
