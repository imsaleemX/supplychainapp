import { test } from "node:test";
import assert from "node:assert/strict";
import { countUsers, getDataset, getShared, openDb, putShared, saveDatasets, saveUser, signIn, signOut, userForToken } from "./db.ts";

test("a person signs in with the right password only, and signing out ends the session", () => {
  const db = openDb(":memory:");
  saveUser(db, { email: "buyer@example.test", password: "sample-pass-1", role: "commercial" });
  assert.equal(signIn(db, "buyer@example.test", "wrong-pass"), null);
  assert.equal(signIn(db, "nobody@example.test", "sample-pass-1"), null);
  const token = signIn(db, "BUYER@example.test", "sample-pass-1");
  assert.ok(token);
  assert.equal(userForToken(db, token)?.role, "commercial");
  signOut(db, token!);
  assert.equal(userForToken(db, token), null);
});

test("a session expires after 30 days", () => {
  const db = openDb(":memory:");
  saveUser(db, { email: "s@example.test", password: "sample-pass-1", role: "store", storeCode: "101" });
  const start = new Date("2026-12-01T00:00:00Z");
  const token = signIn(db, "s@example.test", "sample-pass-1", start)!;
  assert.equal(userForToken(db, token, new Date("2026-12-30T00:00:00Z"))?.storeCode, "101");
  assert.equal(userForToken(db, token, new Date("2027-01-01T00:00:00Z")), null);
});

test("passwords are not stored as typed, and changing a user signs them out", () => {
  const db = openDb(":memory:");
  saveUser(db, { email: "s@example.test", password: "sample-pass-1", role: "store", storeCode: "101" });
  const stored = (db.prepare("SELECT password_hash FROM users").get() as { password_hash: string }).password_hash;
  assert.ok(!stored.includes("sample-pass-1"));
  const token = signIn(db, "s@example.test", "sample-pass-1")!;
  saveUser(db, { email: "s@example.test", password: "sample-pass-2", role: "store", storeCode: "102" });
  assert.equal(userForToken(db, token), null);
  assert.equal(countUsers(db), 1);
});

test("a store user needs a store code, and passwords need 8 characters", () => {
  const db = openDb(":memory:");
  assert.throws(() => saveUser(db, { email: "s@example.test", password: "sample-pass-1", role: "store" }));
  assert.throws(() => saveUser(db, { email: "c@example.test", password: "short", role: "commercial" }));
});

test("a new upload replaces both copies; shared values are saved per key", () => {
  const db = openDb(":memory:");
  const u = saveUser(db, { email: "c@example.test", password: "sample-pass-1", role: "commercial" });
  saveDatasets(db, u.id, "first", "2026-12-01", { a: 1 }, { b: 1 });
  saveDatasets(db, u.id, "second", "2026-12-10", { a: 2 }, { b: 2 });
  assert.deepEqual(getDataset(db, "full"), { label: "second", uploadDate: "2026-12-10", payload: { a: 2 } });
  assert.deepEqual(getDataset(db, "store")?.payload, { b: 2 });
  assert.equal(getShared(db, "orders:confirmed"), null);
  putShared(db, u.id, "orders:confirmed", [{ id: "x" }]);
  assert.deepEqual(getShared(db, "orders:confirmed"), [{ id: "x" }]);
});
