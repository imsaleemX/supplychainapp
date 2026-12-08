// Checks how collections are found from item names, and the totals.
// Made-up sample names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupBaseName, groupKey, groupRows, sumRows } from "./groups.ts";

test("the style code and a trailing variant in brackets are dropped", () => {
  assert.equal(groupBaseName("Demo Star Necklace Silver 8mm (W) #AB1234"), "Demo Star Necklace Silver 8mm");
  assert.equal(groupBaseName("Demo Letter Pendant (A)"), "Demo Letter Pendant");
  assert.equal(groupBaseName("Demo Letter Pendant( B)"), "Demo Letter Pendant");
  assert.equal(groupBaseName("Demo  Mug Blue"), "Demo Mug Blue");
});

test("same name but a different vendor is a different collection", () => {
  assert.notEqual(groupKey({ vendor: "Vendor A", name: "Demo Mug #1" }), groupKey({ vendor: "Vendor B", name: "Demo Mug #2" }));
  assert.equal(groupKey({ vendor: "Vendor A", name: "Demo Mug #1" }), groupKey({ vendor: "Vendor A", name: "demo mug #2" }));
});

test("collections become one row where their first item was; single items stay items", () => {
  const list = [
    { vendor: "V", name: "Demo Ring #1" },
    { vendor: "V", name: "Demo Bowl" },
    { vendor: "V", name: "Demo Ring #2" },
    { vendor: "V", name: "Demo Ring #3" },
  ];
  const rows = groupRows(list);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].kind, "group");
  assert.equal(rows[0].kind === "group" && rows[0].name, "Demo Ring");
  assert.equal(rows[0].kind === "group" && rows[0].members.length, 3);
  assert.equal(rows[1].kind, "item");
});

test("totals add up stock and sales; cover counts negative stock as zero", () => {
  const s = sumRows(
    [
      { stockQty: 10, stockValue: 900, salesCost90: 90, salesCostMtd: 7 },
      { stockQty: -2, stockValue: -100, salesCost90: 0, salesCostMtd: 0 },
    ],
    7,
  );
  assert.equal(s.count, 2);
  assert.equal(s.stockQty, 8);
  assert.equal(s.stockValue, 800);
  assert.equal(s.monthlySales, 30);
  assert.equal(s.forwardCover, 900 / (90 / (90 / 7)));
  assert.equal(s.spotCover, 900 / 7);
  assert.equal(sumRows([], 7).forwardCover, null);
});
