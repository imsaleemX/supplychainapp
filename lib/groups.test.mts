// Checks how collections (product lines) are found from item names, and the
// totals. Made-up sample names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findCollections, groupRows, sumRows } from "./groups.ts";

const V = "Demo Vendor";
const names = [
  "Brand Jwl Starlight 925 Silv Necklace (W) #A1",
  "Brand Jwl Starlight 925 Silv Ring (W) #A2",
  "Brand-Mini Starlight - Earrings 925 Sil #A3",
  "Brand Orbit Necklace 2-26 \"Noon\" 925 Silv #B1",
  "Brand Orbit Necklace 2-26 \"Seen\" 925 Silv #B2",
  "Brand Ocean Line Fig Coll Silv Earrings #C1",
  "Brand Ocean Line Olives Coll Silv Necklace #C2",
  "Brand Jwl La Luna Brass Necklace (W) #D1",
  "Brand Jwl La Luna Brass Necklace (W) #D2",
  "Brand Jwl Meadow Brass Ring #E1",
  "Brand Jwl Pebble Brass Ring #F1",
];
const items = names.map((name) => ({ vendor: V, name }));
const of = findCollections(items);
const line = (name: string) => of({ vendor: V, name }).name;

test("the line name is found after the brand and category words", () => {
  assert.equal(line(names[0]), "Starlight");
  assert.equal(line(names[2]), "Starlight"); // other prefix, same line
  assert.equal(line(names[3]), "Orbit"); // letters in quotes are variants of one line
  assert.equal(line(names[5]), "Ocean"); // different designs of one line
  assert.equal(line(names[6]), "Ocean");
  assert.equal(line(names[7]), "La Luna"); // a short first word takes the next word
});

test("same line name at another vendor is another collection", () => {
  const two = findCollections([
    { vendor: "A", name: "Demo Starlight Ring" },
    { vendor: "B", name: "Demo Starlight Ring" },
  ]);
  assert.notEqual(two({ vendor: "A", name: "Demo Starlight Ring" }).key, two({ vendor: "B", name: "Demo Starlight Ring" }).key);
});

test("collections become one row where their first item was; single items stay items", () => {
  const rows = groupRows(items, of);
  const groups = rows.filter((r) => r.kind === "group");
  assert.deepEqual(
    groups.map((g) => (g.kind === "group" ? [g.name, g.members.length] : null)),
    [
      ["Starlight", 3],
      ["Orbit", 2],
      ["Ocean", 2],
      ["La Luna", 2],
    ],
  );
  assert.equal(rows.length, 6); // 4 collections + 2 single items
  assert.equal(rows[0].kind, "group");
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
