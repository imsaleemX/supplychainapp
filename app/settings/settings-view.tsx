"use client";

import { useMemo, useState } from "react";
import { COUNTRIES, DEFAULT_LEAD_TIMES, FALLBACK_COUNTRY, resolveDataDate, type Country } from "@/lib/settings";
import { resetSettings, sharedEnabled, updateSettings, useData, useOrders, useSettings } from "@/lib/store";
import { DEFAULT_HOLY_DATES } from "@/lib/seasons";
import { openOrdersFor, summariseVendors } from "@/lib/vendors";

const compact = (n: number) =>
  n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });

const weeksInput = (v: string) => Math.max(0, Math.round(Number(v) || 0));

export default function SettingsView() {
  const data = useData();
  const settings = useSettings();
  const [search, setSearch] = useState("");

  const uploadDate = data.status === "ready" ? data.meta.uploadDate : null;
  const dataDate = resolveDataDate(settings, uploadDate);

  // Per-vendor numbers, recalculated whenever a setting changes. Uses the same
  // calculation as the vendor list, open orders included, so the numbers match.
  const orders = useOrders();
  const vendors = useMemo(() => {
    if (data.status !== "ready" || !dataDate) return [];
    return summariseVendors(data.items, settings, dataDate, openOrdersFor(data.items, orders).onOrder, data.brandMonths)
      .vendors.map((v) => ({
        name: v.name,
        items: v.items.length,
        orderNow: v.urgent,
        orderValue: v.orderValue,
        atRisk: v.salesAtRisk,
        country: v.country,
        weeks: v.leadTimeWeeks,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [data, settings, dataDate, orders]);

  const totals = vendors.reduce(
    (t, v) => ({
      orderNow: t.orderNow + v.orderNow,
      orderValue: t.orderValue + v.orderValue,
      atRisk: t.atRisk + v.atRisk,
      notSet: t.notSet + (v.country ? 0 : 1),
    }),
    { orderNow: 0, orderValue: 0, atRisk: 0, notSet: 0 },
  );

  const q = search.trim().toLowerCase();
  const shown = vendors.filter((v) => !q || v.name.toLowerCase().includes(q));

  function setCountry(vendor: string, country: Country | "") {
    updateSettings((s) => {
      const vendorCountry = { ...s.vendorCountry };
      if (country) vendorCountry[vendor] = country;
      else delete vendorCountry[vendor];
      return { ...s, vendorCountry };
    });
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-violet-700">Planning settings</p>
          <h1 className="mt-1 text-2xl font-bold text-zinc-900">Lead times & order rules</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {sharedEnabled ? "Shared with the commercial team." : "Saved in this browser."} Every number in the app recalculates as soon as you change something.
          </p>
        </div>
        <button
          onClick={() => confirm("Reset all settings, including vendor countries?") && resetSettings()}
          className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-100"
        >
          Reset to defaults
        </button>
      </header>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        {/* Order rules */}
        <section className="rounded-lg border border-zinc-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-zinc-900">Order rules</h2>
          <div className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
            <NumberField
              label="Safety weeks"
              hint="Buffer kept on top of the lead time"
              value={settings.safetyWeeks}
              onChange={(v) => updateSettings((s) => ({ ...s, safetyWeeks: weeksInput(v) }))}
            />
            <NumberField
              label="Order cover weeks"
              hint="Extra weeks of sales each order adds"
              value={settings.orderCoverWeeks}
              onChange={(v) => updateSettings((s) => ({ ...s, orderCoverWeeks: weeksInput(v) }))}
            />
            <NumberField
              label="OTB weeks"
              hint="Weeks of planned sales the open-to-buy covers"
              value={settings.otbWeeks}
              onChange={(v) => updateSettings((s) => ({ ...s, otbWeeks: weeksInput(v) }))}
            />
            <NumberField
              label="Markdown %"
              hint="Markdown on excess stock (0–90)"
              value={settings.markdownPct}
              onChange={(v) => updateSettings((s) => ({ ...s, markdownPct: Math.min(90, weeksInput(v)) }))}
            />
            <label className="block">
              <span className="font-medium text-zinc-800">Data as of</span>
              <input
                type="date"
                value={dataDate ?? ""}
                onChange={(e) => updateSettings((s) => ({ ...s, dataDate: e.target.value || null }))}
                className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5"
              />
              <span className="mt-1 block text-xs text-zinc-500">
                {settings.dataDate ? (
                  <button
                    onClick={() => updateSettings((s) => ({ ...s, dataDate: null }))}
                    className="text-violet-700 hover:underline"
                  >
                    Use upload date{uploadDate ? ` (${uploadDate})` : ""}
                  </button>
                ) : (
                  "Upload date of the Excel"
                )}
              </span>
            </label>
          </div>
        </section>

        {/* Lead time per country */}
        <section className="rounded-lg border border-zinc-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-zinc-900">Lead time by vendor country (weeks, PI to warehouse)</h2>
          <div className="mt-3 grid grid-cols-3 gap-3 text-sm sm:grid-cols-5">
            {COUNTRIES.map((c) => (
              <NumberField
                key={c}
                label={c}
                hint={settings.leadTimes[c] === DEFAULT_LEAD_TIMES[c] ? "default" : `default ${DEFAULT_LEAD_TIMES[c]}`}
                value={settings.leadTimes[c]}
                onChange={(v) =>
                  updateSettings((s) => ({ ...s, leadTimes: { ...s.leadTimes, [c]: weeksInput(v) } }))
                }
              />
            ))}
          </div>
          <p className="mt-2 text-xs text-zinc-500">
            China 19 = PI 2 + production 10 + transit 6 + port 1. India/Turkey 17 = transit 4. Vendors with no
            country use the {FALLBACK_COUNTRY} lead time.
          </p>
        </section>

        {/* Overview forecast: growth and Ramadan / Hajj dates */}
        <section className="rounded-lg border border-zinc-200 bg-white p-4 lg:col-span-2">
          <h2 className="text-sm font-semibold text-zinc-900">Overview forecast: growth, Ramadan and Hajj</h2>
          <p className="mt-1 text-xs text-zinc-500">
            The Overview&apos;s 2027 forecast = 2026&apos;s full-year pace × (1 + growth), spread around the seasons: 2 months before Ramadan + Ramadan, and 45 days
            before Hajj + the Hajj days (8–13 Dhul Hijjah). The dates are the expected Umm al-Qura dates: correct them when the moon sighting is announced.
          </p>
          <div className="mt-3 grid gap-4 text-sm sm:grid-cols-[160px_1fr]">
            <label className="block">
              <span className="font-medium text-zinc-800">2027 growth %</span>
              <input
                type="number"
                min={-50}
                max={100}
                value={settings.growthPct}
                onChange={(e) => {
                  const v = Math.round(Number(e.target.value));
                  if (Number.isFinite(v)) updateSettings((s) => ({ ...s, growthPct: Math.max(-50, Math.min(100, v)) }));
                }}
                className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5"
              />
              <span className="mt-1 block text-xs text-zinc-500">−50 to 100; 0 = same as 2026</span>
            </label>
            <div className="overflow-x-auto">
              <table className="text-sm">
                <thead className="text-left text-xs text-zinc-500">
                  <tr>
                    <th className="pr-3 font-medium">Year</th>
                    <th className="pr-3 font-medium">Ramadan starts</th>
                    <th className="pr-3 font-medium">Ramadan ends</th>
                    <th className="pr-3 font-medium">Hajj starts (8 DH)</th>
                    <th className="pr-3 font-medium">Hajj ends (13 DH)</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.keys(DEFAULT_HOLY_DATES.ramadan).map((year) => (
                    <tr key={year}>
                      <td className="pr-3 font-medium text-zinc-700">{year}</td>
                      {(["ramadan", "hajj"] as const).flatMap((kind) =>
                        (["start", "end"] as const).map((edge) => (
                          <td key={`${kind}-${edge}`} className="py-1 pr-3">
                            <input
                              type="date"
                              aria-label={`${kind === "ramadan" ? "Ramadan" : "Hajj"} ${year} ${edge}`}
                              value={settings.holyDates[kind][year]?.[edge] ?? ""}
                              onChange={(e) => {
                                const v = e.target.value;
                                if (!v) return;
                                updateSettings((s) => {
                                  const period = { ...s.holyDates[kind][year], [edge]: v };
                                  // Keep start on or before end.
                                  if (period.start > period.end) return s;
                                  return { ...s, holyDates: { ...s.holyDates, [kind]: { ...s.holyDates[kind], [year]: period } } };
                                });
                              }}
                              className="rounded-md border border-zinc-300 px-2 py-1"
                            />
                          </td>
                        )),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              <button
                onClick={() => updateSettings((s) => ({ ...s, holyDates: DEFAULT_HOLY_DATES }))}
                className="mt-2 text-xs text-violet-700 hover:underline"
              >
                Reset to the expected dates
              </button>
            </div>
          </div>
        </section>
      </div>

      {data.status === "loading" && <p className="mt-6 text-sm text-zinc-500">Loading data…</p>}
      {data.status === "empty" && (
        <p className="mt-6 rounded-lg border border-dashed border-zinc-300 bg-white p-6 text-center text-sm text-zinc-600">
          Upload the Excel on the dashboard to set countries for your vendors.
        </p>
      )}

      {data.status === "ready" && (
        <>
          {/* Impact of the current settings */}
          <section className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile label="Order now" value={totals.orderNow.toLocaleString()} sub="items past their last order date" tone="text-red-700" />
            <Tile label="Suggested order value" value={compact(totals.orderValue)} sub="at cost, Order-now items" />
            <Tile label="Sales at risk" value={compact(totals.atRisk)} sub="lost while out of stock" tone="text-red-700" />
            <Tile
              label="Country not set"
              value={`${totals.notSet} / ${vendors.length}`}
              sub={`vendors planned with the ${FALLBACK_COUNTRY} lead time`}
              tone={totals.notSet ? "text-amber-700" : "text-emerald-700"}
            />
          </section>

          {/* Vendors */}
          <section className="mt-4 rounded-lg border border-zinc-200 bg-white">
            <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 p-3">
              <h2 className="text-sm font-semibold text-zinc-900">Vendors</h2>
              <input
                placeholder="Search vendor"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="ml-auto w-64 rounded-md border border-zinc-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-zinc-50 text-left text-zinc-600">
                  <tr>
                    <th className="px-3 py-2 font-medium">Vendor</th>
                    <th className="px-3 py-2 text-right font-medium">Items</th>
                    <th className="px-3 py-2 font-medium">Country</th>
                    <th className="px-3 py-2 text-right font-medium">Lead time</th>
                    <th className="px-3 py-2 text-right font-medium">Order now</th>
                    <th className="px-3 py-2 text-right font-medium">Order value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {shown.map((v) => (
                    <tr key={v.name} className="hover:bg-zinc-50">
                      <td className="max-w-96 truncate px-3 py-2 text-zinc-900" title={v.name}>{v.name}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-zinc-600">{v.items}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <select
                            aria-label={`Country for ${v.name}`}
                            value={v.country ?? ""}
                            onChange={(e) => setCountry(v.name, e.target.value as Country | "")}
                            className="rounded-md border border-zinc-300 px-2 py-1"
                          >
                            <option value="">— not set —</option>
                            {COUNTRIES.map((c) => <option key={c}>{c}</option>)}
                          </select>
                          {!v.country && (
                            <span className="whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                              country not set
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                        {v.weeks} wks
                        {!v.country && <span className="block text-xs text-zinc-400">{FALLBACK_COUNTRY} default</span>}
                      </td>
                      <td className={`px-3 py-2 text-right tabular-nums ${v.orderNow ? "font-semibold text-red-700" : "text-zinc-400"}`}>
                        {v.orderNow}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{v.orderValue ? compact(v.orderValue) : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {shown.length === 0 && <p className="p-6 text-center text-sm text-zinc-500">No vendors match.</p>}
            </div>
          </section>
        </>
      )}
    </main>
  );
}

function NumberField(props: { label: string; hint: string; value: number; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="font-medium text-zinc-800">{props.label}</span>
      <input
        type="number"
        min={0}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5"
      />
      <span className="mt-1 block text-xs text-zinc-500">{props.hint}</span>
    </label>
  );
}

function Tile(props: { label: string; value: string; sub: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-zinc-500">{props.label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${props.tone ?? "text-zinc-900"}`}>{props.value}</div>
      <div className="mt-1 text-xs text-zinc-500">{props.sub}</div>
    </div>
  );
}
