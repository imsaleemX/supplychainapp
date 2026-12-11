// Checks the Ramadan / Hajj season forecast (owner, 11 Dec 2026). Made-up numbers only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_HOLY_DATES, parseHolyDates, seasonalPlan, seasonFactors, seasonLift, seasonOn, seasonsOf, windowFactor, type HolyDates } from "./seasons.ts";
import { parseSettings } from "./settings.ts";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const list = seasonsOf(DEFAULT_HOLY_DATES);

test("seasons: 2 months before Ramadan + Ramadan; 45 days before Hajj + the Hajj days", () => {
  const r27 = list.find((s) => s.kind === "ramadan" && s.year === 2027)!;
  assert.equal(iso(r27.start), "2026-12-08"); // 8 Feb 2027 − 2 months
  assert.equal(iso(r27.end), "2027-03-09");
  const h27 = list.find((s) => s.kind === "hajj" && s.year === 2027)!;
  assert.equal(iso(h27.start), "2027-03-30"); // 14 May 2027 − 45 days
  assert.equal(iso(h27.end), "2027-05-19");
  assert.equal(seasonOn(day("2027-01-15"), list)?.kind, "ramadan");
  assert.equal(seasonOn(day("2027-04-20"), list)?.kind, "hajj");
  assert.equal(seasonOn(day("2027-08-01"), list), null);
});

test("saved holy dates are read safely: a broken year falls back to the default", () => {
  const h = parseHolyDates({ ramadan: { "2027": { start: "2027-02-10", end: "2027-03-11" }, "2028": { start: "x", end: "y" } }, hajj: null });
  assert.deepEqual(h.ramadan["2027"], { start: "2027-02-10", end: "2027-03-11" });
  assert.deepEqual(h.ramadan["2028"], DEFAULT_HOLY_DATES.ramadan["2028"]);
  assert.deepEqual(h.hajj, DEFAULT_HOLY_DATES.hajj);
  const s = parseSettings({ growthPct: 12, holyDates: { ramadan: { "2026": { start: "2026-03-01", end: "2026-02-01" } } } });
  assert.equal(s.growthPct, 12);
  assert.deepEqual(s.holyDates.ramadan["2026"], DEFAULT_HOLY_DATES.ramadan["2026"]); // end before start: default
  assert.equal(parseSettings({ growthPct: 500 }).growthPct, 0);
});

// A simple year: one season of each kind, far from the year's ends.
const simple: HolyDates = {
  ramadan: { "2026": { start: "2026-03-01", end: "2026-03-31" }, "2027": { start: "2027-03-01", end: "2027-03-31" } },
  hajj: { "2026": { start: "2026-07-01", end: "2026-07-05" }, "2027": { start: "2027-07-01", end: "2027-07-05" } },
};
const simpleList = seasonsOf(simple);
const dataDate = day("2026-12-31");

test("the season lift compares a season day with a normal day (2026 only)", () => {
  // Every day sells 1 a day, but March (Ramadan) sells 3 a day.
  const months = [31, 28, 93, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const lift = seasonLift(months, dataDate, simpleList);
  // Ramadan season = Jan–Mar (2 months before + March): (31 + 28 + 93) ÷ 90 days = 1.69 a day.
  assert.ok(Math.abs(lift.ramadan - 152 / 90) < 1e-9);
  assert.ok(Math.abs(lift.hajj - 1) < 1e-9); // Hajj season sells like a normal day
  assert.ok(Math.abs(lift.normalPerDay - 1) < 1e-9);
});

test("2027 months follow the season lift and add up to the forecast; seasons get extra units and order-by dates", () => {
  const months = [31, 28, 93, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const plan = seasonalPlan(months, 3650, dataDate, simpleList, 10);
  const total = plan.months.reduce((a, v) => a + v, 0);
  assert.ok(Math.abs(total - 3650) < 1e-6);
  assert.ok(plan.months[2] > plan.months[7]); // March (in season) above August
  const ramadan = plan.seasons.find((s) => s.kind === "ramadan" && s.year === 2027)!;
  assert.ok(ramadan.extra > 0);
  // A normal day's share of the year: 3,650 ÷ (365 days + 90 season days × (lift − 1)).
  const normalDay = 3650 / (365 + 90 * (ramadan.lift - 1));
  assert.ok(Math.abs(ramadan.units - 90 * ramadan.lift * normalDay) < 1e-6);
  assert.ok(Math.abs(ramadan.extra - 90 * (ramadan.lift - 1) * normalDay) < 1e-6);
  // Season starts 1 Jan 2027; 10 weeks earlier = 23 Oct 2026.
  assert.equal(iso(ramadan.orderBy), "2026-10-23");
  const hajj = plan.seasons.find((s) => s.kind === "hajj")!;
  assert.equal(hajj.extra, 0); // no lift, nothing extra
});

test("a brand with no 2026 sales gets an even spread and no season extra", () => {
  const plan = seasonalPlan(Array(12).fill(0), 365, dataDate, simpleList, 0);
  assert.ok(Math.abs(plan.months[0] - 31) < 1e-9);
  assert.ok(plan.seasons.every((s) => s.extra === 0));
});

test("with a mid-year data date only the days seen count, and 2027 still covers the whole year", () => {
  // Data as of 30 June 2026: Jan–Jun seen (1 a day, March 3 a day); Jul–Dec not yet.
  const months = [31, 28, 93, 30, 31, 30, 0, 0, 0, 0, 0, 0];
  const lift = seasonLift(months, day("2026-06-30"), simpleList);
  assert.ok(Math.abs(lift.normalPerDay - 1) < 1e-9); // empty future months are not read as zero sales
  const plan = seasonalPlan(months, 3650, day("2026-06-30"), simpleList, 0);
  assert.ok(Math.abs(plan.months.reduce((a, v) => a + v, 0) - 3650) < 1e-6);
  assert.ok(plan.months[9] > 250); // October 2027 still gets a normal share
});

test("order window factor: above 1 when the window falls in the brand's strong season, 1 without a season shape", () => {
  const lift = { ramadan: 2, hajj: 1 };
  // From 31 Dec 2026, the next 13 weeks are all Ramadan season (Jan–Mar 2027) in the simple calendar.
  const f = windowFactor(lift, simpleList, dataDate, 13);
  // A whole year of weights: 275 normal days + 90 Ramadan days × 2 = 455 → average 455/365.
  assert.ok(Math.abs(f - 2 / (455 / 365)) < 0.02);
  assert.ok(windowFactor(lift, simpleList, day("2026-04-01"), 8) < 1); // Apr–May 2026: no season, while the year ahead has Ramadan 2027
  assert.equal(windowFactor({ ramadan: 1, hajj: 1 }, simpleList, dataDate, 13), 1);
  // From the brand × month sheet: a brand not in the sheet has no shape.
  const full = [31, 28, 93, 30, 31, 30, 31, 31, 30, 31, 30, 31].map((qty, i) => ({ month: i + 1, qty }));
  const factor = seasonFactors({ "Brand A": full }, simple, dataDate);
  assert.equal(factor("Brand B", 13), 1);
  assert.equal(factor(undefined, 13), 1);
  assert.ok(factor("Brand A", 13) > 1);
});
