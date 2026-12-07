// Checks the planning settings against issue #2's acceptance criteria.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_APP_SETTINGS,
  leadTimeFor,
  parseSettings,
  planSettingsFor,
  resolveDataDate,
  type AppSettings,
} from "./settings.ts";

const withCountries = (vendorCountry: AppSettings["vendorCountry"]): AppSettings => ({
  ...DEFAULT_APP_SETTINGS,
  vendorCountry,
});

test("default lead times: China 19, India 17, Turkey 17, Local 2, Other 19", () => {
  assert.deepEqual(DEFAULT_APP_SETTINGS.leadTimes, { China: 19, India: 17, Turkey: 17, Local: 2, Other: 19 });
});

test("default safety 10 weeks, order cover 13 weeks, data date = upload date", () => {
  assert.equal(DEFAULT_APP_SETTINGS.safetyWeeks, 10);
  assert.equal(DEFAULT_APP_SETTINGS.orderCoverWeeks, 13);
  assert.equal(DEFAULT_APP_SETTINGS.dataDate, null);
});

test("a vendor's lead time follows its country", () => {
  const s = withCountries({ "Vendor A": "India", "Vendor B": "Local" });
  assert.deepEqual(leadTimeFor("Vendor A", s), { country: "India", weeks: 17 });
  assert.deepEqual(leadTimeFor("Vendor B", s), { country: "Local", weeks: 2 });
});

test("a vendor with no country set uses the China lead time", () => {
  assert.deepEqual(leadTimeFor("Vendor X", withCountries({})), { country: null, weeks: 19 });
});

test("an edited country total is used for its vendors", () => {
  const s = { ...withCountries({ "Vendor A": "Turkey" }), leadTimes: { ...DEFAULT_APP_SETTINGS.leadTimes, Turkey: 15 } };
  assert.equal(leadTimeFor("Vendor A", s).weeks, 15);
});

test("data date: typed date wins, otherwise the upload date", () => {
  assert.equal(resolveDataDate(DEFAULT_APP_SETTINGS, "2026-12-07"), "2026-12-07");
  assert.equal(resolveDataDate({ ...DEFAULT_APP_SETTINGS, dataDate: "2026-11-30" }, "2026-12-07"), "2026-11-30");
});

test("planSettingsFor passes the vendor's lead time and the rules to the engine", () => {
  const s = { ...withCountries({ "Vendor A": "India" }), safetyWeeks: 8, orderCoverWeeks: 26 };
  const p = planSettingsFor("Vendor A", s, "2026-12-07");
  assert.equal(p.leadTimeWeeks, 17);
  assert.equal(p.safetyWeeks, 8);
  assert.equal(p.orderCoverWeeks, 26);
  assert.equal(p.dataDate.toISOString(), "2026-12-07T00:00:00.000Z");
});

test("saved settings: missing or broken values fall back to defaults", () => {
  assert.deepEqual(parseSettings(null), DEFAULT_APP_SETTINGS);
  const s = parseSettings({
    leadTimes: { China: 20, India: -3, Mars: 5 },
    vendorCountry: { "Vendor A": "Turkey", "Vendor B": "Atlantis" },
    safetyWeeks: "ten",
    orderCoverWeeks: 26,
    dataDate: "not a date",
  });
  assert.deepEqual(s.leadTimes, { China: 20, India: 17, Turkey: 17, Local: 2, Other: 19 });
  assert.deepEqual(s.vendorCountry, { "Vendor A": "Turkey" });
  assert.equal(s.safetyWeeks, 10);
  assert.equal(s.orderCoverWeeks, 26);
  assert.equal(s.dataDate, null);
});
