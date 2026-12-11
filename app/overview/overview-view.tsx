"use client";

// Commercial overview (issue #35): the whole picture on one page.
// Brands by month (2026), brand history and 2027 forecast, the 2027 plan
// around Ramadan and Hajj (owner: 2026 only, no older years), and stores.
// Every block can be clicked to go to the items or the store behind it.

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { shortDate } from "@/app/item-panel";
import {
  brandHistory,
  brandMonthTable,
  mainVendors,
  MIN_PEAK_UNITS,
  MONTH_NAMES,
  PEAK_RATIO,
  segmentMix,
  storeRows,
  type Metric,
} from "@/lib/overview";
import { seasonalPlan, seasonsOf, type SeasonKind } from "@/lib/seasons";
import { isoToDate, leadTimeFor, resolveDataDate } from "@/lib/settings";
import Link from "next/link";
import { chooseStore, setBrand, useData, useSettings, useToday } from "@/lib/store";

const num = (n: number) => Math.round(n).toLocaleString("en-US");
const compact = (n: number) => n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
const pct = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(Math.round(n * 100))}%`;
const STORE_PAGE = 25;

/** Violet shade for a heat-map cell: 0 = none, 1 = the row's biggest month. */
function heat(share: number) {
  if (!(share > 0)) return "bg-white text-zinc-400";
  const steps = [
    "bg-violet-50 text-zinc-900",
    "bg-violet-100 text-zinc-900",
    "bg-violet-200 text-zinc-900",
    "bg-violet-300 text-zinc-900",
    "bg-violet-500 text-white",
    "bg-violet-700 text-white",
  ];
  return steps[Math.min(steps.length - 1, Math.floor(share * steps.length))];
}

export default function OverviewView() {
  const router = useRouter();
  const data = useData({ allBrands: true });
  const settings = useSettings();
  const today = useToday();
  const [metric, setMetric] = useState<Metric>("qty");
  const [segment, setSegment] = useState<string | null>(null);
  const [storeLimit, setStoreLimit] = useState(STORE_PAGE);
  const goTo = (id: "months" | "history" | "plan" | "stores") =>
    document.getElementById(`overview-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  const ready = data.status === "ready" ? data : null;
  const view = useMemo(() => {
    if (!ready) return null;
    const iso = resolveDataDate(settings, ready.meta.uploadDate);
    if (!iso) return null;
    const date = isoToDate(iso);
    // 2027 = 2026's full-year pace × (1 + the growth % set in Settings). Older years are not used.
    const growth = settings.growthPct / 100;
    const history = brandHistory(ready.items, date).map((h) => ({ ...h, forecast27: h.full26 * (1 + growth) }));
    const vendors = mainVendors(ready.items);
    const lead = Object.fromEntries(Object.entries(vendors).map(([b, v]) => [b, leadTimeFor(v, settings).weeks]));
    const seasons = seasonsOf(settings.holyDates);
    const plans = Object.entries(ready.brandMonths ?? {}).flatMap(([brand, list]) => {
      const forecast27 = history.find((h) => h.brand === brand)?.forecast27 ?? 0;
      const qty = Array(12).fill(0);
      for (const m of list) if (m.month >= 1 && m.month <= 12) qty[m.month - 1] = m.qty;
      if (forecast27 <= 0 || qty.every((v) => v <= 0)) return [];
      const plan = seasonalPlan(qty, forecast27, date, seasons, lead[brand] ?? 0);
      const average = forecast27 / 12;
      return [
        {
          brand,
          forecast27,
          average,
          leadTimeWeeks: plan.leadTimeWeeks,
          lift: plan.lift,
          seasons: plan.seasons,
          months: plan.months.map((units, month) => ({ month, units, peak: units > average * PEAK_RATIO, extra: Math.max(0, units - average) })),
        },
      ];
    });
    plans.sort((a, b) => b.forecast27 - a.forecast27);
    // Each brand's seasons with extra units worth planning for, soonest order-by date first.
    const peaks = plans
      .flatMap((p) => p.seasons.filter((s) => s.extra >= MIN_PEAK_UNITS).map((s) => ({ ...s, brand: p.brand, leadTimeWeeks: p.leadTimeWeeks })))
      .sort((a, b) => a.orderBy.getTime() - b.orderBy.getTime() || b.extra - a.extra);
    // Which 2027 months a season touches, for the month headers.
    const year = date.getUTCFullYear() + 1;
    const monthSeasons = MONTH_NAMES.map((_, m) => {
      const from = Date.UTC(year, m, 1);
      const to = Date.UTC(year, m + 1, 0);
      return [...new Set(seasons.filter((s) => s.start.getTime() <= to && s.end.getTime() >= from).map((s) => s.kind))];
    });
    const seasons27 = seasons.filter((s) => s.end.getTime() >= Date.UTC(year, 0, 1) && s.start.getTime() <= Date.UTC(year, 11, 31));
    return {
      date,
      history,
      vendors,
      plans,
      peaks,
      monthSeasons,
      seasons27,
      growth,
      table: ready.brandMonths ? brandMonthTable(ready.brandMonths, metric, date) : null,
      units: ready.brandMonths ? brandMonthTable(ready.brandMonths, "qty", date) : null,
      stores: ready.storeBrandQty ? storeRows(ready.stores, ready.storeBrandQty, ready.storeMonths, date) : [],
      mix: segmentMix(ready.stores, ready.storeBrandQty),
    };
  }, [ready, settings, metric]);

  if (data.status === "loading") return <Page>Loading…</Page>;
  if (!ready || !view) return <Page>No data loaded yet. Upload the Excel file on the Vendors page first.</Page>;

  const { date, history, vendors, plans, peaks, monthSeasons, seasons27, growth, table, units, stores, mix } = view;
  const seasonName = (kind: SeasonKind, year: number) => `${kind === "ramadan" ? "Ramadan" : "Hajj"} ${year} season`;
  const range = (a: Date, b: Date) => `${shortDate(a)} – ${shortDate(b)}`;
  // Brands in the item list can be opened in All items; a brand only in the month sheet has no items to show.
  const itemBrands = new Set(history.map((h) => h.brand));
  const openBrand = (b: string) => {
    if (!itemBrands.has(b)) return;
    setBrand(b);
    router.push("/items");
  };
  const openStore = (code: string) => {
    chooseStore(code);
    router.push("/store");
  };

  // Tiles.
  const full26 = history.reduce((a, h) => a + h.full26, 0);
  const forecast27 = history.reduce((a, h) => a + h.forecast27, 0);
  const plan27 = Array.from({ length: 12 }, (_, m) => plans.reduce((a, p) => a + p.months[m].units, 0));
  // Months, averages and the busiest month use the brands that have a month pattern, so they add up.
  const planTotal = plans.reduce((a, p) => a + p.forecast27, 0);
  const planAverage = planTotal / 12;
  const unplanned = history.filter((h) => h.forecast27 > 0 && !plans.some((p) => p.brand === h.brand));
  const bestMonth = plan27.indexOf(Math.max(...plan27));
  // "Order now" when the order-by date has passed: today, or the data date if that is later.
  const now = today && isoToDate(today) > date ? isoToDate(today) : date;
  const overdue = peaks.filter((p) => p.orderBy < now);
  const nextPeak = peaks.find((p) => p.orderBy >= now);
  const shownStores = segment ? stores.filter((s) => (s.segment || "(no type)") === segment) : stores;
  const mixTotal = mix.reduce((a, m) => a + m.sales, 0);

  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-8 sm:px-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-widest text-violet-700">Commercial overview</p>
        <h1 className="mt-1 text-2xl font-bold text-zinc-900">Brands, months and stores</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Data as of <span className="font-medium text-zinc-700">{shortDate(date)}</span> · {ready.meta.label}. Click any block to see what is behind it.
        </p>
      </header>

      <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Units sold in 2026" value={num(units?.ytd ?? history.reduce((a, h) => a + h.ytd26, 0))} sub={`about ${num(full26)} for the full year`} onClick={() => goTo("months")} />
        <Tile
          label="2027 forecast"
          value={`${num(forecast27)} units`}
          sub={`2026 pace ${pct(growth)} (growth set in Settings) · 2026 only`}
          tone="text-emerald-700"
          onClick={() => goTo("history")}
        />
        <Tile
          label="Busiest month in 2027"
          value={plans.length ? MONTH_NAMES[bestMonth] : "–"}
          sub={
            plans.length
              ? `${num(plan27[bestMonth])} units, ${pct(plan27[bestMonth] / planAverage - 1)} on an average month${bestMonth === date.getUTCMonth() ? ` (est.: from 1–${date.getUTCDate()} ${MONTH_NAMES[bestMonth]})` : ""}`
              : "needs the brand × month sheet"
          }
          tone="text-amber-700"
          onClick={() => goTo("plan")}
        />
        {overdue.length > 0 ? (
          <Tile
            label="Seasons to order now"
            value={`${overdue.length} late`}
            sub={`their order-by date has passed${nextPeak ? ` · next: ${shortDate(nextPeak.orderBy)}, ${nextPeak.brand}, ${seasonName(nextPeak.kind, nextPeak.year)}` : ""}`}
            tone="text-red-700"
            onClick={() => goTo("plan")}
          />
        ) : (
          <Tile
            label="Next order-by date"
            value={nextPeak ? shortDate(nextPeak.orderBy) : "–"}
            sub={nextPeak ? `${nextPeak.brand}, ${seasonName(nextPeak.kind, nextPeak.year)} (+${num(nextPeak.extra)} units)` : "no season stands out"}
            onClick={() => goTo("plan")}
          />
        )}
      </section>

      {/* 1. Brands by month */}
      <section id="overview-months" className="mt-8 scroll-mt-4 rounded-lg border border-zinc-200 bg-white">
        <SectionHead
          title="Brands by month, 2026"
          note={`Darker = a bigger month for that brand. ${MONTH_NAMES[date.getUTCMonth()]} is 1–${date.getUTCDate()} ${MONTH_NAMES[date.getUTCMonth()]} scaled up to a full month (est.). Click a brand or a month to see its items.`}
        >
          <div className="flex rounded-md border border-zinc-300 text-xs" role="group" aria-label="Show units or value">
            {(["qty", "value"] as const).map((m) => (
              <button
                key={m}
                onClick={() => setMetric(m)}
                aria-pressed={metric === m}
                className={`px-3 py-1 ${metric === m ? "bg-violet-700 text-white" : "text-zinc-600 hover:bg-zinc-100"} ${m === "qty" ? "rounded-l-md" : "rounded-r-md"}`}
              >
                {m === "qty" ? "Units" : "Sales value"}
              </button>
            ))}
          </div>
        </SectionHead>
        {table ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-zinc-50 text-xs text-zinc-500">
                <tr>
                  <th className="px-3 py-2 text-left">Brand</th>
                  {MONTH_NAMES.map((m) => (
                    <th key={m} className="px-2 py-2 text-right">
                      {m}
                    </th>
                  ))}
                  <th className="px-3 py-2 text-right">2026 so far</th>
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r) => {
                  const max = Math.max(...r.months.map((v) => v ?? 0));
                  return (
                    <tr key={r.brand} className="border-t border-zinc-100">
                      <td className="px-3 py-1.5">
                        <button
                          onClick={() => openBrand(r.brand)}
                          disabled={!itemBrands.has(r.brand)}
                          className="font-medium text-zinc-900 enabled:hover:text-violet-700 enabled:hover:underline"
                          title={itemBrands.has(r.brand) ? `Show ${r.brand}'s items` : `${r.brand} has no items in the item list`}
                        >
                          {r.brand}
                        </button>
                      </td>
                      {r.months.map((v, m) => (
                        <td key={m} className="p-0.5">
                          <button
                            onClick={() => openBrand(r.brand)}
                            disabled={!itemBrands.has(r.brand)}
                            title={`${r.brand}, ${MONTH_NAMES[m]} 2026: ${v === null ? "not yet" : `${metric === "qty" ? num(v) + " units" : compact(v)}${r.estimated[m] ? " (est.)" : ""}`}. Click for its items.`}
                            className={`w-full rounded px-1.5 py-1 text-right text-xs tabular-nums transition hover:ring-2 hover:ring-violet-400 ${heat(v === null ? 0 : v / max)}`}
                          >
                            {v === null ? "–" : compact(v)}
                            {r.estimated[m] && <span className="ml-0.5 opacity-70">*</span>}
                          </button>
                        </td>
                      ))}
                      <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-zinc-900">{metric === "qty" ? num(r.ytd) : compact(r.ytd)}</td>
                    </tr>
                  );
                })}
                <tr className="border-t-2 border-zinc-200 bg-zinc-50 font-semibold">
                  <td className="px-3 py-2">All brands</td>
                  {table.totals.map((v, m) => (
                    <td key={m} className="px-2 py-2 text-right text-xs tabular-nums">
                      {v === null ? "–" : compact(v)}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right tabular-nums">{metric === "qty" ? num(table.ytd) : compact(table.ytd)}</td>
                </tr>
              </tbody>
            </table>
            <p className="px-4 py-2 text-xs text-zinc-500">* estimated: the month is not over yet.</p>
          </div>
        ) : (
          <p className="p-4 text-sm text-zinc-500">This file has no brand × month sheet, so there are no monthly figures.</p>
        )}
      </section>

      {/* 2. Brand history and forecast */}
      <section id="overview-history" className="mt-8 scroll-mt-4 rounded-lg border border-zinc-200 bg-white">
        <SectionHead
          title="Brand history and 2027 forecast (units)"
          note={`2026 full year = sold so far, scaled up. 2027 = 2026 full year × (1 ${growth >= 0 ? "+" : "−"} ${Math.abs(Math.round(growth * 100))}%), the growth set in Settings. 2023–2025 are shown for reference only and are not used. Click a brand to see its items.`}
        />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-500">
              <tr>
                <th className="px-3 py-2 text-left">Brand</th>
                <th className="px-3 py-2 text-right">2023</th>
                <th className="px-3 py-2 text-right">2024</th>
                <th className="px-3 py-2 text-right">2025</th>
                <th className="px-3 py-2 text-right">2026 so far</th>
                <th className="px-3 py-2 text-right">2026 full year (est.)</th>
                <th className="px-3 py-2 text-right">2027 forecast (2026 × growth)</th>
                <th className="px-3 py-2 text-right">2027 vs 2026</th>
                <th className="px-3 py-2 text-left">Trend</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => {
                const years = [h.y23, h.y24, h.y25, h.full26, h.forecast27];
                const max = Math.max(1, ...years);
                const change = h.full26 > 0 ? h.forecast27 / h.full26 - 1 : null;
                return (
                  <tr key={h.brand} className="border-t border-zinc-100 hover:bg-violet-50">
                    <td className="px-3 py-2 font-medium text-zinc-900">
                      <button onClick={() => openBrand(h.brand)} className="hover:text-violet-700 hover:underline" title={`Show ${h.brand}'s items`}>
                        {h.brand}
                      </button>{" "}
                      <span className="text-xs font-normal text-zinc-400">{num(h.items)} items</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-600">{num(h.y23)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-600">{num(h.y24)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-600">{num(h.y25)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-900">{num(h.ytd26)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-900">{num(h.full26)}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums text-emerald-800">{num(h.forecast27)}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${change === null ? "text-zinc-400" : change >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                      {change === null ? "new" : pct(change)}
                    </td>
                    <td className="px-3 py-2">
                      <svg viewBox="0 0 100 24" className="h-6 w-28" role="img" aria-label={`2023 to 2027: ${years.map(num).join(", ")}`}>
                        {years.map((v, i) => (
                          <rect key={i} x={i * 20 + 3} width={14} y={24 - (v / max) * 22} height={(v / max) * 22} rx={1.5} fill={i === 4 ? "#16a34a" : i === 3 ? "#f59e0b" : "#d4d4d8"} />
                        ))}
                      </svg>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. Which months need more stock */}
      <section id="overview-plan" className="mt-8 scroll-mt-4 rounded-lg border border-zinc-200 bg-white">
        <SectionHead
          title="2027 around Ramadan and Hajj (units)"
          note={`Seasons: 2 months before Ramadan + Ramadan, and 45 days before Hajj + the Hajj days. Each brand's 2027 forecast is spread over the days of 2027: a season day sells as much more as it did in 2026, a normal day as a normal 2026 day. Amber = a month more than ${Math.round((PEAK_RATIO - 1) * 100)}% above an average month. Order-by = season start minus the main vendor's lead time.`}
        >
          <Link href="/settings" className="whitespace-nowrap text-xs text-violet-700 hover:underline">
            Change dates or growth in Settings
          </Link>
        </SectionHead>
        {seasons27.length > 0 && (
          <div className="flex flex-wrap gap-2 px-4 pt-4 text-xs">
            {seasons27.map((s) => (
              <span
                key={`${s.kind}-${s.year}`}
                className={`rounded-full px-2.5 py-1 ${s.kind === "ramadan" ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}
                title={`${s.kind === "ramadan" ? "Ramadan" : "Hajj days"} ${range(s.holy.start, s.holy.end)}`}
              >
                <span className="font-semibold">{seasonName(s.kind, s.year)}</span> {range(s.start, s.end)}
              </span>
            ))}
          </div>
        )}
        {plans.length ? (
          <div className="grid gap-6 p-4 xl:grid-cols-[1fr_380px]">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-zinc-500">
                  <tr>
                    <th className="px-2 py-2 text-left">Brand</th>
                    {MONTH_NAMES.map((m, i) => (
                      <th key={m} className="px-1 py-2 text-right align-bottom">
                        <span className="flex justify-end gap-0.5">
                          {monthSeasons[i].map((k) => (
                            <span
                              key={k}
                              title={k === "ramadan" ? "Ramadan season" : "Hajj season"}
                              className={`rounded px-1 text-[10px] font-semibold ${k === "ramadan" ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}
                            >
                              {k === "ramadan" ? "R" : "H"}
                            </span>
                          ))}
                        </span>
                        {m}
                      </th>
                    ))}
                    <th className="px-2 py-2 text-right align-bottom">Avg month</th>
                  </tr>
                </thead>
                <tbody>
                  {plans.map((p) => (
                    <tr key={p.brand} className="border-t border-zinc-100">
                      <td className="px-2 py-1.5">
                        <button onClick={() => openBrand(p.brand)} className="font-medium text-zinc-900 hover:text-violet-700 hover:underline" title={`Show ${p.brand}'s items`}>
                          {p.brand}
                        </button>
                      </td>
                      {p.months.map((m) => (
                        <td key={m.month} className="p-0.5">
                          <button
                            onClick={() => openBrand(p.brand)}
                            title={`${p.brand}, ${MONTH_NAMES[m.month]} 2027: ${num(m.units)} units${m.peak ? ` (+${num(m.extra)} over an average month)` : ""}. Click for its items.`}
                            className={`w-full rounded px-1 py-1 text-right text-xs tabular-nums transition hover:ring-2 hover:ring-violet-400 ${m.peak ? "bg-amber-200 font-semibold text-amber-950" : "bg-zinc-50 text-zinc-600"}`}
                          >
                            {compact(m.units)}
                          </button>
                        </td>
                      ))}
                      <td className="px-2 py-1.5 text-right text-xs tabular-nums text-zinc-500" title={`Ramadan season ×${p.lift.ramadan.toFixed(2)}, Hajj season ×${p.lift.hajj.toFixed(2)} a normal day (2026)`}>
                        {compact(p.average)}
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-zinc-200 font-semibold">
                    <td className="px-2 py-2">All brands</td>
                    {plan27.map((v, m) => (
                      <td key={m} className={`px-1 py-2 text-right text-xs tabular-nums ${m === bestMonth ? "text-amber-800" : ""}`}>
                        {compact(v)}
                      </td>
                    ))}
                    <td className="px-2 py-2 text-right text-xs tabular-nums">{compact(planAverage)}</td>
                  </tr>
                </tbody>
              </table>
              {unplanned.length > 0 && (
                <p className="mt-2 text-xs text-amber-800">
                  Not in this table (no 2026 monthly figures in the brand × month sheet, e.g. a differently spelt name):{" "}
                  {unplanned.map((h) => `${h.brand} (${num(h.forecast27)} units)`).join(", ")}. The 2027 forecast tile includes them.
                </p>
              )}
            </div>
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">Order-by dates for the seasons</h3>
              <p className="text-xs text-zinc-500">
                Seasons with {MIN_PEAK_UNITS}+ extra units for a brand. &quot;Order now&quot; = the date has passed for that lead time.
              </p>
              <ol className="mt-2 max-h-[28rem] divide-y divide-zinc-100 overflow-y-auto rounded-lg border border-zinc-200">
                {peaks.map((p) => {
                  const late = p.orderBy < now;
                  return (
                    <li key={`${p.brand}-${p.kind}-${p.year}`}>
                      <button onClick={() => openBrand(p.brand)} className="w-full px-3 py-2 text-left text-sm hover:bg-violet-50" title={`Show ${p.brand}'s items`}>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-medium text-zinc-900">
                            {p.brand} · {seasonName(p.kind, p.year)}
                          </span>
                          <span className={`whitespace-nowrap text-xs font-semibold ${late ? "text-red-700" : "text-zinc-700"}`}>
                            {late ? "Order now" : `by ${shortDate(p.orderBy)}`}
                          </span>
                        </div>
                        <div className="text-xs text-zinc-500">
                          {range(p.start, p.end)}: {num(p.units)} units, +{num(p.extra)} over normal days (×{p.lift.toFixed(1)} a day) · {vendors[p.brand]},{" "}
                          {p.leadTimeWeeks} wks lead time
                        </div>
                      </button>
                    </li>
                  );
                })}
                {!peaks.length && <li className="px-3 py-2 text-sm text-zinc-500">No season stands out: in 2026 these brands sold about the same in and out of the seasons.</li>}
              </ol>
            </div>
          </div>
        ) : (
          <p className="p-4 text-sm text-zinc-500">This needs the brand × month sheet and items with 2026 sales.</p>
        )}
      </section>

      {/* 4. Stores */}
      <section id="overview-stores" className="mt-8 scroll-mt-4 rounded-lg border border-zinc-200 bg-white">
        <SectionHead
          title="Stores"
          note="Sales value share by store type (click one to show only those stores), then each store's 2026 units by month and its top brands. Click a store to open its Store demand view."
        />
        {mix.length > 0 && (
          <div className="grid gap-2 p-4 sm:grid-cols-2 xl:grid-cols-4">
            {mix.map((m) => {
              const active = segment === m.segment;
              return (
                <button
                  key={m.segment}
                  onClick={() => {
                    setSegment(active ? null : m.segment);
                    setStoreLimit(STORE_PAGE);
                  }}
                  aria-pressed={active}
                  className={`rounded-md border px-3 py-2 text-left text-sm transition hover:border-violet-400 ${active ? "border-violet-600 ring-2 ring-violet-200" : "border-zinc-200"}`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-medium text-zinc-900" title={m.segment}>
                      {m.segment}
                    </span>
                    <span className="text-xs tabular-nums text-zinc-500">{mixTotal > 0 ? `${((m.sales / mixTotal) * 100).toFixed(1)}%` : ""}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-zinc-100">
                    <div className="h-1.5 rounded-full bg-violet-600" style={{ width: `${mixTotal > 0 ? (m.sales / mixTotal) * 100 : 0}%` }} />
                  </div>
                  <div className="mt-1 text-xs text-zinc-500">
                    {compact(m.sales)} sales · {num(m.units)} units · {m.stores} {m.stores === 1 ? "store" : "stores"}
                  </div>
                </button>
              );
            })}
          </div>
        )}
        {stores.some((s) => !s.hasMonths) && (
          <p className="mx-4 mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Some stores have no monthly figures in the saved data (shown as –). Upload the file again to see their months.
          </p>
        )}
        {stores.length ? (
          <div className="overflow-x-auto border-t border-zinc-200">
            <table className="w-full text-sm">
              <thead className="bg-zinc-50 text-xs text-zinc-500">
                <tr>
                  <th className="px-3 py-2 text-left">Store</th>
                  <th className="px-3 py-2 text-left">Type</th>
                  <th className="px-3 py-2 text-right">Units 2026</th>
                  {MONTH_NAMES.map((m) => (
                    <th key={m} className="px-1 py-2 text-right">
                      {m}
                    </th>
                  ))}
                  <th className="px-3 py-2 text-left">Top brands</th>
                </tr>
              </thead>
              <tbody>
                {shownStores.slice(0, storeLimit).map((s) => {
                  const max = Math.max(...s.months.map((v) => v ?? 0));
                  const top = Object.entries(s.brands)
                    .filter(([, v]) => v > 0)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 3);
                  return (
                    <tr key={s.code} className="border-t border-zinc-100 hover:bg-violet-50">
                      <td className="max-w-72 px-3 py-1.5">
                        <button onClick={() => openStore(s.code)} className="block max-w-full text-left" title={`Open ${s.name} in Store demand`}>
                          <span className="block truncate font-medium text-zinc-900 hover:text-violet-700 hover:underline">{s.name}</span>
                          <span className="block text-xs text-zinc-400">{s.code}</span>
                        </button>
                      </td>
                      <td className="px-3 py-1.5 text-xs text-zinc-600">{s.segment}</td>
                      <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{num(s.units)}</td>
                      {s.months.map((v, m) => (
                        <td key={m} className="p-0.5">
                          <div
                            title={`${MONTH_NAMES[m]}: ${v === null ? "not yet" : `${num(v)} units${s.estimated[m] ? " (est.)" : ""}`}`}
                            className={`rounded px-1 py-1 text-right text-xs tabular-nums ${heat(v === null ? 0 : v / max)}`}
                          >
                            {v === null ? "–" : compact(v)}
                          </div>
                        </td>
                      ))}
                      <td className="px-3 py-1.5 text-xs text-zinc-600">
                        {top.map(([b, v]) => `${b} ${s.units > 0 ? Math.round((v / s.units) * 100) : 0}%`).join(" · ")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {shownStores.length > storeLimit && (
              <button onClick={() => setStoreLimit((l) => l + STORE_PAGE)} className="w-full border-t border-zinc-200 py-2 text-sm text-violet-700 hover:bg-zinc-50">
                Show more ({num(shownStores.length - storeLimit)} more stores)
              </button>
            )}
          </div>
        ) : (
          <p className="p-4 text-sm text-zinc-500">
            No store figures in the saved data. Upload the multi-brand export again: its store sheets (&quot;Unitwise Sales Contri%&quot; and &quot;Monthly Unit
            brand wise Sales&quot;) give the stores, their brands and their months.
          </p>
        )}
      </section>
    </main>
  );
}

function SectionHead({ title, note, children }: { title: string; note: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 px-4 py-3">
      <div className="max-w-4xl">
        <h2 className="text-sm font-semibold text-zinc-900">{title}</h2>
        <p className="mt-0.5 text-xs text-zinc-500">{note}</p>
      </div>
      {children}
    </div>
  );
}

function Tile({ label, value, sub, tone, onClick }: { label: string; value: string; sub: string; tone?: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="group rounded-lg border border-zinc-200 bg-white p-4 text-left transition hover:border-violet-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-violet-600"
    >
      <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-zinc-500">
        {label}
        <span className="normal-case tracking-normal text-violet-700 opacity-0 transition group-hover:opacity-100">View →</span>
      </div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${tone ?? "text-zinc-900"}`}>{value}</div>
      <div className="mt-1 text-xs text-zinc-500">{sub}</div>
    </button>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 text-sm text-zinc-600 sm:px-6">{children}</main>;
}
