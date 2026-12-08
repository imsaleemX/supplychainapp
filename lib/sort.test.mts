// Checks sorting (high to low by default) and the sell-through formula.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextSort, sortByNumber, sortByText } from "./sort.ts";
import { sellThrough, type Item } from "./cover.ts";

test("high to low, low to high, and empty values always last", () => {
  const rows = [{ n: 2 }, { n: null }, { n: 9 }, { n: 5 }];
  assert.deepEqual(sortByNumber(rows, (r) => r.n, "desc").map((r) => r.n), [9, 5, 2, null]);
  assert.deepEqual(sortByNumber(rows, (r) => r.n, "asc").map((r) => r.n), [2, 5, 9, null]);
});

test("ties keep their original order", () => {
  const rows = [{ id: "a", n: 1 }, { id: "b", n: 1 }, { id: "c", n: 3 }];
  assert.deepEqual(sortByNumber(rows, (r) => r.n, "desc").map((r) => r.id), ["c", "a", "b"]);
});

test("clicking a header: a new column starts high to low, the same column flips", () => {
  assert.deepEqual(nextSort(null, "sold"), { key: "sold", dir: "desc" });
  assert.deepEqual(nextSort({ key: "sold", dir: "desc" }, "sold"), { key: "sold", dir: "asc" });
  assert.deepEqual(nextSort({ key: "sold", dir: "asc" }, "stock"), { key: "stock", dir: "desc" });
});

const item = (qty26: number, stockQty: number) => ({ qty26, stockQty }) as Item;

test("sell-through = sold in 2026 ÷ (sold in 2026 + stock)", () => {
  assert.equal(sellThrough(item(80, 20)), 0.8);
  assert.equal(sellThrough(item(0, 50)), 0); // nothing sold
  assert.equal(sellThrough(item(30, 0)), 1); // sold out
  assert.equal(sellThrough(item(30, -10)), 1); // negative stock counts as 0
  assert.equal(sellThrough(item(0, 0)), null); // nothing to sell
});

test("text sort: A→Z and Z→A, ignoring case", () => {
  const rows = ["beta", "Alpha", "gamma"];
  assert.deepEqual(sortByText(rows, (r) => r, "asc"), ["Alpha", "beta", "gamma"]);
  assert.deepEqual(sortByText(rows, (r) => r, "desc"), ["gamma", "beta", "Alpha"]);
});

test("a text column starts A→Z when first clicked", () => {
  assert.deepEqual(nextSort(null, "vendor", "asc"), { key: "vendor", dir: "asc" });
  assert.deepEqual(nextSort({ key: "vendor", dir: "asc" }, "vendor", "asc"), { key: "vendor", dir: "desc" });
});
