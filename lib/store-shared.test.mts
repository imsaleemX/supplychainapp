// The shared-database save path of lib/store.ts (reviews of PR #42 and #43),
// against a fake app server. node --test runs each test file in its own process,
// so switching the shared database on here does not affect the other tests.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.NEXT_PUBLIC_SHARED_DB = "1";

// ---------- a fake app server ----------
const saved = new Map<string, unknown>();
const puts: { key: string; value: unknown }[] = [];
let failLoads = false;
let inFlight = 0;

(globalThis as Record<string, unknown>).fetch = async (url: string, init?: RequestInit) => {
  inFlight++;
  try {
    await new Promise((r) => setTimeout(r, Math.random() * 10)); // answers arrive in any order
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url === "/api/me") return json({ user: { email: "c@example.test", role: "commercial", storeCode: null, name: null } });
    const key = decodeURIComponent(url.replace("/api/shared/", ""));
    if (init?.method === "PUT") {
      const { value } = JSON.parse(String(init.body));
      saved.set(key, value);
      puts.push({ key, value });
      return json({ ok: true });
    }
    if (failLoads) return json({ error: "simulated failure" }, 500);
    return json({ value: saved.has(key) ? saved.get(key) : null });
  } finally {
    inFlight--;
  }
};

/** Waits until the fake server has been quiet for a moment. */
async function settle() {
  for (let quiet = 0; quiet < 5; ) {
    await new Promise((r) => setTimeout(r, 15));
    quiet = inFlight === 0 ? quiet + 1 : 0;
  }
}

const store = await import("./store.ts");
const { sharedErrorStore } = await import("./shared.ts");

const order = (id: string) => ({
  id,
  vendor: "Vendor A",
  placedDate: "2026-12-07",
  leadTimeWeeks: 19,
  eta: "2027-04-19",
  lines: [{ key: "k1", code: "C1", name: "Sample", qty: 10, unitCost: 5 }],
  status: "open" as const,
});

test("a change is applied to the latest saved value, so a colleague's change is kept", async () => {
  saved.set("planning:settings", { safetyWeeks: 8 }); // saved by a colleague
  store.updateSettings((s) => ({ ...s, orderCoverWeeks: 26 }));
  await settle();
  const s = saved.get("planning:settings") as { safetyWeeks: number; orderCoverWeeks: number };
  assert.equal(s.safetyWeeks, 8);
  assert.equal(s.orderCoverWeeks, 26);
});

test("quick changes are saved in order, and the last one wins", async () => {
  puts.length = 0;
  for (let w = 1; w <= 6; w++) store.updateSettings((s) => ({ ...s, otbWeeks: w }));
  await settle();
  const sent = puts.filter((p) => p.key === "planning:settings").map((p) => (p.value as { otbWeeks: number }).otbWeeks);
  assert.deepEqual(sent, [1, 2, 3, 4, 5, 6]);
  assert.equal((saved.get("planning:settings") as { otbWeeks: number }).otbWeeks, 6);
});

test("when the latest value can't be loaded, nothing is saved over the team's data", async () => {
  saved.set("orders:confirmed", [order("o-1"), order("o-2")]);
  puts.length = 0;
  failLoads = true;
  store.confirmOrder(order("o-3"));
  await settle();
  failLoads = false;
  assert.equal(puts.filter((p) => p.key === "orders:confirmed").length, 0);
  assert.equal((saved.get("orders:confirmed") as unknown[]).length, 2);
  assert.match(sharedErrorStore.get() ?? "", /not saved/);
});

test("a change that fails is reported, the queue keeps going, and the next save clears the message", async () => {
  sharedErrorStore.set(null);
  store.updateSettings(() => {
    throw new Error("broken change");
  });
  store.updateSettings((s) => ({ ...s, markdownPct: 20 }));
  await settle();
  assert.equal((saved.get("planning:settings") as { markdownPct: number }).markdownPct, 20);
  assert.equal(sharedErrorStore.get(), null);
});
