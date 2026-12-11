// Ramadan and Hajj seasons (owner, 11 Dec 2026): the forecast for the
// Overview is built around these seasons instead of past years, because the
// market changes fast. Only 2026 is used.
//
//   Ramadan season = 2 months before Ramadan + Ramadan
//   Hajj season    = 1.5 months (45 days) before Hajj + the Hajj days
//
// The dates follow the Hijri calendar, so they move about 11 days earlier
// each year. The defaults are the expected Umm al-Qura dates and can be
// changed in Settings. Pure functions, so they can be tested.

export type Period = { start: string; end: string };
/** Year → the Ramadan month / the Hajj days (8–13 Dhul Hijjah), as YYYY-MM-DD. */
export type HolyDates = { ramadan: Record<string, Period>; hajj: Record<string, Period> };

export const DEFAULT_HOLY_DATES: HolyDates = {
  ramadan: {
    "2026": { start: "2026-02-18", end: "2026-03-19" },
    "2027": { start: "2027-02-08", end: "2027-03-09" },
    "2028": { start: "2028-01-28", end: "2028-02-26" },
  },
  hajj: {
    "2026": { start: "2026-05-25", end: "2026-05-30" },
    "2027": { start: "2027-05-14", end: "2027-05-19" },
    "2028": { start: "2028-05-03", end: "2028-05-08" },
  },
};

export const RAMADAN_LEAD_MONTHS = 2;
export const HAJJ_LEAD_DAYS = 45;

export type SeasonKind = "ramadan" | "hajj";
export type Season = {
  kind: SeasonKind;
  /** The year of the Ramadan / Hajj itself. */
  year: number;
  /** The whole season, lead-in included (UTC midnight). */
  start: Date;
  end: Date;
  /** The Ramadan month / Hajj days themselves. */
  holy: { start: Date; end: Date };
};

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const utc = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const isIso = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** Reads saved holy dates safely: a missing or broken year falls back to the default. */
export function parseHolyDates(raw: unknown): HolyDates {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<SeasonKind, unknown>>;
  const out: HolyDates = { ramadan: {}, hajj: {} };
  for (const kind of ["ramadan", "hajj"] as const) {
    const saved = (r[kind] && typeof r[kind] === "object" ? r[kind] : {}) as Record<string, unknown>;
    for (const year of Object.keys(DEFAULT_HOLY_DATES[kind])) {
      const p = saved[year] as Partial<Period> | undefined;
      out[kind][year] = p && isIso(p.start) && isIso(p.end) && p.start <= p.end ? { start: p.start, end: p.end } : DEFAULT_HOLY_DATES[kind][year];
    }
  }
  return out;
}

/** Every season with its lead-in, in date order. */
export function seasonsOf(h: HolyDates): Season[] {
  const list: Season[] = [];
  for (const [year, p] of Object.entries(h.ramadan)) {
    const holyStart = utc(p.start);
    const start = new Date(holyStart);
    start.setUTCMonth(start.getUTCMonth() - RAMADAN_LEAD_MONTHS);
    list.push({ kind: "ramadan", year: Number(year), start, end: utc(p.end), holy: { start: holyStart, end: utc(p.end) } });
  }
  for (const [year, p] of Object.entries(h.hajj)) {
    const holyStart = utc(p.start);
    list.push({ kind: "hajj", year: Number(year), start: new Date(holyStart.getTime() - HAJJ_LEAD_DAYS * DAY_MS), end: utc(p.end), holy: { start: holyStart, end: utc(p.end) } });
  }
  return list.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** The season a day falls in (Ramadan first if they ever overlap), or null for a normal day. */
export function seasonOn(day: Date, list: Season[]): Season | null {
  const t = day.getTime();
  return list.find((s) => s.kind === "ramadan" && t >= s.start.getTime() && t <= s.end.getTime()) ?? list.find((s) => t >= s.start.getTime() && t <= s.end.getTime()) ?? null;
}

const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

/**
 * How much a brand sells a day in each kind of season compared with a normal
 * day, from its 2026 months (each month spread evenly over its days, up to
 * the data date). 1 = same as a normal day. A kind with no days seen counts
 * as normal (1).
 */
export function seasonLift(monthQty: number[], dataDate: Date, list: Season[]): { ramadan: number; hajj: number; normalPerDay: number } {
  const year = dataDate.getUTCFullYear();
  const sum = { ramadan: 0, hajj: 0, normal: 0 };
  const days = { ramadan: 0, hajj: 0, normal: 0 };
  for (let m = 0; m <= dataDate.getUTCMonth(); m++) {
    const total = daysInMonth(year, m);
    const seen = m === dataDate.getUTCMonth() ? dataDate.getUTCDate() : total;
    const perDay = Math.max(monthQty[m] ?? 0, 0) / seen;
    for (let d = 1; d <= seen; d++) {
      const kind = seasonOn(new Date(Date.UTC(year, m, d)), list)?.kind ?? "normal";
      sum[kind] += perDay;
      days[kind] += 1;
    }
  }
  const normalPerDay = days.normal ? sum.normal / days.normal : 0;
  const lift = (k: SeasonKind) => (days[k] && normalPerDay > 0 ? sum[k] / days[k] / normalPerDay : 1);
  return { ramadan: lift("ramadan"), hajj: lift("hajj"), normalPerDay };
}

export type SeasonPlan = {
  kind: SeasonKind;
  year: number;
  start: Date;
  end: Date;
  /** Forecast units in the whole season. */
  units: number;
  /** Units above what the same days would sell at a normal rate. */
  extra: number;
  /** Sales a day in the season ÷ a normal day (2026). */
  lift: number;
  /** Last day to order for stock to arrive by the start of the season. */
  orderBy: Date;
};
export type SeasonalBrandPlan = {
  brand: string;
  forecast27: number;
  /** 2027 units per month (Jan … Dec). */
  months: number[];
  lift: { ramadan: number; hajj: number };
  leadTimeWeeks: number;
  /** The seasons that start or end in 2027 (the next Ramadan season can start in 2026). */
  seasons: SeasonPlan[];
};

/**
 * Spreads a brand's 2027 forecast over the days of 2027: a season day weighs
 * its 2026 lift, a normal day weighs 1. Gives the 2027 months and each 2027
 * season's units, extra units and order-by date (season start minus the lead
 * time). The season's days outside 2027 sell at the same rate.
 */
export function seasonalPlan(monthQty: number[], forecast27: number, dataDate: Date, list: Season[], leadTimeWeeks: number): Omit<SeasonalBrandPlan, "brand"> {
  const lift = seasonLift(monthQty, dataDate, list);
  const year = dataDate.getUTCFullYear() + 1;
  const weightOf = (day: Date) => {
    const s = seasonOn(day, list);
    return s ? lift[s.kind] : 1;
  };
  const yearStart = Date.UTC(year, 0, 1);
  const yearDays = Math.round((Date.UTC(year + 1, 0, 1) - yearStart) / DAY_MS);
  let totalWeight = 0;
  const months = Array(12).fill(0);
  const weights: number[] = [];
  for (let i = 0; i < yearDays; i++) {
    const w = weightOf(new Date(yearStart + i * DAY_MS));
    weights.push(w);
    totalWeight += w;
  }
  const perWeight = totalWeight > 0 ? forecast27 / totalWeight : 0;
  for (let i = 0; i < yearDays; i++) months[new Date(yearStart + i * DAY_MS).getUTCMonth()] += weights[i] * perWeight;
  const seasons = list
    .filter((s) => s.end.getTime() >= yearStart && s.start.getTime() < Date.UTC(year + 1, 0, 1))
    .map((s) => {
      const days = Math.round((s.end.getTime() - s.start.getTime()) / DAY_MS) + 1;
      const k = lift[s.kind];
      return {
        kind: s.kind,
        year: s.year,
        start: s.start,
        end: s.end,
        units: days * k * perWeight,
        extra: Math.max(0, days * (k - 1) * perWeight),
        lift: k,
        orderBy: new Date(s.start.getTime() - leadTimeWeeks * WEEK_MS),
      };
    });
  return { forecast27, months, lift: { ramadan: lift.ramadan, hajj: lift.hajj }, leadTimeWeeks, seasons };
}

// ---------- seasons in order planning (whole app) ----------

/**
 * How much a brand sells a week over the next `weeks` weeks compared with an
 * average week of the coming year, given its season lift. 1 = an average
 * week; above 1 when the window falls in its strong seasons.
 */
export function windowFactor(lift: { ramadan: number; hajj: number }, list: Season[], from: Date, weeks: number): number {
  const weight = (t: number) => {
    const s = seasonOn(new Date(t), list);
    return s ? lift[s.kind] : 1;
  };
  const start = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()) + DAY_MS;
  let year = 0;
  for (let i = 0; i < 365; i++) year += weight(start + i * DAY_MS);
  const days = Math.max(1, Math.round(weeks * 7));
  let window = 0;
  for (let i = 0; i < days; i++) window += weight(start + i * DAY_MS);
  return year > 0 ? window / days / (year / 365) : 1;
}

/**
 * A lookup of season factors per brand and window length, from the 2026
 * brand × month sheet. Brands not in the sheet get 1 (no season shape).
 */
export function seasonFactors(
  brandMonths: Record<string, { month: number; qty: number }[]> | null,
  holy: HolyDates,
  dataDate: Date,
): (brand: string | undefined, weeks: number) => number {
  const list = seasonsOf(holy);
  const lifts = new Map<string, { ramadan: number; hajj: number }>();
  const cache = new Map<string, number>();
  return (brand, weeks) => {
    const months = brand ? brandMonths?.[brand] : undefined;
    if (!brand || !months) return 1;
    const key = `${brand}|${weeks}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    let lift = lifts.get(brand);
    if (!lift) {
      const qty = Array(12).fill(0);
      for (const m of months) if (m.month >= 1 && m.month <= 12) qty[m.month - 1] = m.qty;
      const l = seasonLift(qty, dataDate, list);
      lift = { ramadan: l.ramadan, hajj: l.hajj };
      lifts.set(brand, lift);
    }
    const f = windowFactor(lift, list, dataDate, weeks);
    cache.set(key, f);
    return f;
  };
}
