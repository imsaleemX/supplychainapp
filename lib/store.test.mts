// Checks that saved orders and drafts are never overwritten by a change made
// before any page has shown them (review finding on PR #15).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "./create-store.ts";

// A stand-in for the browser's localStorage.
const saved = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => saved.get(k) ?? null,
  setItem: (k: string, v: string) => void saved.set(k, String(v)),
  removeItem: (k: string) => void saved.delete(k),
};

// Each import of store.ts with a different query string is a fresh "page load".
async function freshPage() {
  return import(`./store.ts?load=${Math.random()}`) as Promise<typeof import("./store.ts")>;
}

const order = (vendor: string) => ({
  id: `${vendor}-1`,
  vendor,
  placedDate: "2026-12-07",
  leadTimeWeeks: 19,
  eta: "2027-04-19",
  lines: [{ key: "k1", code: "C1", name: "Sample", qty: 10, unitCost: 5 }],
  status: "open" as const,
});

test("confirming an order after a reload keeps the orders confirmed before", async () => {
  saved.clear();
  (await freshPage()).confirmOrder(order("Vendor A"));
  (await freshPage()).confirmOrder(order("Vendor B")); // reload, then confirm again
  const orders = JSON.parse(saved.get("orders:confirmed")!);
  assert.deepEqual(orders.map((o: { vendor: string }) => o.vendor), ["Vendor A", "Vendor B"]);
});

test("adding to a draft after a reload keeps the lines added before", async () => {
  saved.clear();
  const line = { code: "C1", name: "Sample", qty: 10, unitCost: 5 };
  (await freshPage()).addToDraft("Vendor A", "k1", line);
  (await freshPage()).addToDraft("Vendor A", "k2", line);
  assert.deepEqual(Object.keys(JSON.parse(saved.get("orders:drafts")!)["Vendor A"]), ["k1", "k2"]);
});

test("changing a setting after a reload keeps the other saved settings", async () => {
  saved.clear();
  (await freshPage()).updateSettings((s) => ({ ...s, safetyWeeks: 8 }));
  (await freshPage()).updateSettings((s) => ({ ...s, orderCoverWeeks: 26 }));
  const s = JSON.parse(saved.get("planning:settings")!);
  assert.equal(s.safetyWeeks, 8);
  assert.equal(s.orderCoverWeeks, 26);
});

test("the store loads saved data only once", () => {
  let loads = 0;
  const store = createStore(0, () => {
    loads++;
    store.set(42);
  });
  store.load();
  store.subscribe(() => {});
  store.load();
  assert.equal(loads, 1);
  assert.equal(store.get(), 42);
});
