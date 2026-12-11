// Planning settings (issue #2): vendor country → lead time, safety weeks,
// order cover weeks and the "data as of" date. Pure functions only, so they
// can be tested; saving in the browser lives in lib/store.ts.

import { DEFAULT_PLAN_SETTINGS, type PlanSettings } from "./cover.ts";
import { DEFAULT_HOLY_DATES, parseHolyDates, type HolyDates } from "./seasons.ts";

export const COUNTRIES = ["China", "India", "Turkey", "Local", "Other"] as const;
export type Country = (typeof COUNTRIES)[number];

/** Total weeks from order to warehouse, per country of the vendor. */
export const DEFAULT_LEAD_TIMES: Record<Country, number> = {
  China: 19, // PI 2 + production 10 + transit 6 + port 1
  India: 17, // PI 2 + production 10 + transit 4 + port 1
  Turkey: 17, // PI 2 + production 10 + transit 4 + port 1
  Local: 2,
  Other: 19,
};

/** A vendor with no country set is planned as China: the longest, safest lead time. */
export const FALLBACK_COUNTRY: Country = "China";

export type AppSettings = {
  leadTimes: Record<Country, number>;
  /** Vendor name → country. Vendors missing here have "country not set". */
  vendorCountry: Record<string, Country>;
  safetyWeeks: number;
  orderCoverWeeks: number;
  /** Weeks of planned sales the open-to-buy covers (default 26). */
  otbWeeks: number;
  /** Markdown on excess stock, in percent (default 10). */
  markdownPct: number;
  /** "Data as of" date as YYYY-MM-DD, or null to use the upload date. */
  dataDate: string | null;
  /** Growth for the Overview's 2027 forecast, in percent (−50 … 100; default 0 = same as 2026). */
  growthPct: number;
  /** Ramadan and Hajj dates per year, for the season forecast on the Overview. */
  holyDates: HolyDates;
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  leadTimes: { ...DEFAULT_LEAD_TIMES },
  vendorCountry: {},
  safetyWeeks: DEFAULT_PLAN_SETTINGS.safetyWeeks,
  orderCoverWeeks: DEFAULT_PLAN_SETTINGS.orderCoverWeeks,
  otbWeeks: 26,
  markdownPct: 10,
  dataDate: null,
  growthPct: 0,
  holyDates: DEFAULT_HOLY_DATES,
};

const isCountry = (c: unknown): c is Country => COUNTRIES.includes(c as Country);
const weeksOr = (v: unknown, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback;
const isIsoDate = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** Reads saved settings safely: anything missing or invalid falls back to the default. */
export function parseSettings(raw: unknown): AppSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof AppSettings, unknown>>;
  const savedLead = (r.leadTimes && typeof r.leadTimes === "object" ? r.leadTimes : {}) as Record<string, unknown>;
  const leadTimes = Object.fromEntries(
    COUNTRIES.map((c) => [c, weeksOr(savedLead[c], DEFAULT_LEAD_TIMES[c])]),
  ) as Record<Country, number>;
  const vendorCountry: Record<string, Country> = {};
  if (r.vendorCountry && typeof r.vendorCountry === "object") {
    for (const [v, c] of Object.entries(r.vendorCountry)) if (isCountry(c)) vendorCountry[v] = c;
  }
  return {
    leadTimes,
    vendorCountry,
    safetyWeeks: weeksOr(r.safetyWeeks, DEFAULT_APP_SETTINGS.safetyWeeks),
    orderCoverWeeks: weeksOr(r.orderCoverWeeks, DEFAULT_APP_SETTINGS.orderCoverWeeks),
    otbWeeks: weeksOr(r.otbWeeks, DEFAULT_APP_SETTINGS.otbWeeks),
    markdownPct:
      typeof r.markdownPct === "number" && r.markdownPct >= 0 && r.markdownPct <= 90 ? r.markdownPct : DEFAULT_APP_SETTINGS.markdownPct,
    dataDate: isIsoDate(r.dataDate) ? r.dataDate : null,
    growthPct:
      typeof r.growthPct === "number" && Number.isFinite(r.growthPct) && r.growthPct >= -50 && r.growthPct <= 100 ? r.growthPct : DEFAULT_APP_SETTINGS.growthPct,
    holyDates: parseHolyDates(r.holyDates),
  };
}

/** The vendor's country (null = not set) and the lead time used for planning. */
export function leadTimeFor(vendor: string, s: AppSettings): { country: Country | null; weeks: number } {
  const country = s.vendorCountry[vendor] ?? null;
  return { country, weeks: s.leadTimes[country ?? FALLBACK_COUNTRY] };
}

/** "Data as of" date: the one typed in Settings, otherwise the upload date. */
export function resolveDataDate(s: AppSettings, uploadDate: string | null): string | null {
  return s.dataDate ?? uploadDate;
}

/** YYYY-MM-DD → Date at midnight UTC. */
export function isoToDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/**
 * The settings the forecast & order engine needs for one vendor's items.
 * `seasonFactor` says how much the item's brand sells over the order window
 * (lead + safety + order cover weeks) vs an average week (lib/seasons.ts).
 */
export function planSettingsFor(vendor: string, s: AppSettings, dataDate: string, seasonFactor = 1): PlanSettings {
  return {
    leadTimeWeeks: leadTimeFor(vendor, s).weeks,
    safetyWeeks: s.safetyWeeks,
    orderCoverWeeks: s.orderCoverWeeks,
    dataDate: isoToDate(dataDate),
    growth: s.growthPct / 100,
    seasonFactor,
  };
}

/** Weeks an order for this vendor has to cover: lead time + safety + order cover. */
export const orderWindowWeeks = (vendor: string, s: AppSettings) => leadTimeFor(vendor, s).weeks + s.safetyWeeks + s.orderCoverWeeks;
