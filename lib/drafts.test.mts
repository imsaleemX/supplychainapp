// Checks that broken saved draft orders are cleaned up when they load.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDrafts } from "./drafts.ts";

const line = { code: "T1", name: "Sample", qty: 10, unitCost: 5 };

test("a good draft is kept as it is, including keys with special characters", () => {
  const good = { "Vendor A": { "Vendor A\u0000T1\u0000Sample": line } };
  assert.deepEqual(parseDrafts(JSON.parse(JSON.stringify(good))), good);
});

test("anything that is not a draft gives an empty draft", () => {
  for (const bad of [null, "abc", 42, [], [line]]) assert.deepEqual(parseDrafts(bad), {});
});

test("broken vendors and lines are dropped; empty vendors disappear", () => {
  const parsed = parseDrafts({
    "Vendor A": "abc",
    "Vendor B": { k1: line, k2: { ...line, qty: "ten" }, k3: { ...line, qty: 0 }, k4: { ...line, unitCost: null } },
    "Vendor C": { k1: { ...line, code: 7 } },
  });
  assert.deepEqual(parsed, { "Vendor B": { k1: line } });
});
