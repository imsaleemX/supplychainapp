"use client";

// Store requests for the commercial team (issue #40): what every store asked
// for, per item, next to the system suggestion. Warehouse first: only what the
// warehouse can't cover reaches Commercial. Requests and totals more than
// 20% over the suggestion are highlighted with the excess.
// Requests are kept in this browser until the shared database is turned on.

import { Fragment, useMemo, useState } from "react";
import { isoToDate, resolveDataDate } from "@/lib/settings";
import { OVER_LIMIT } from "@/lib/store-demand";
import { consolidate, filterRequests, NO_REQUEST_FILTERS, requestsCsv, type RequestFilters, type RequestRow } from "@/lib/store-requests";
import { seasonFactors } from "@/lib/seasons";
import { warehouseShare } from "@/lib/stores";
import { sharedEnabled, useData, useDemand, useSettings } from "@/lib/store";

const num = (n: number) => Math.round(n).toLocaleString();
const PAGE = 200;

export default function RequestsView() {
  const data = useData({ allBrands: true });
  const settings = useSettings();
  const demand = useDemand();
  const [windowWeeks, setWindowWeeks] = useState(13);
  const [filters, setFilters] = useState<RequestFilters>(NO_REQUEST_FILTERS);
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);

  const ready = data.status === "ready" ? data : null;
  const { all, dataDate } = useMemo(() => {
    const iso = ready ? resolveDataDate(settings, ready.meta.uploadDate) : null;
    const date = iso ? isoToDate(iso) : null;
    if (!ready || !date) return { all: null, dataDate: date };
    const stores = [...ready.stores].sort((a, b) => (b.sales26 ?? 0) - (a.sales26 ?? 0) || a.name.localeCompare(b.name));
    return {
      all: consolidate(ready.items, stores, ready.storeBrandQty ?? null, demand, {
        dataDate: date,
        windowWeeks,
        whShare: warehouseShare(stores),
        growth: settings.growthPct / 100,
        seasonFactor: seasonFactors(ready.brandMonths, settings.holyDates, date),
      }),
      dataDate: date,
    };
  }, [ready, settings, demand, windowWeeks]);

  const shown = useMemo(() => (all ? filterRequests(all, filters) : null), [all, filters]);
  // Choices for the filters, from what the stores asked for.
  const choices = useMemo(() => {
    const rows = all?.rows ?? [];
    const sorted = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b));
    return {
      brands: sorted(rows.map((r) => r.brand)),
      vendors: sorted(rows.map((r) => r.vendor)),
      segments: sorted((all?.stores ?? []).map((s) => s.segment)),
    };
  }, [all]);

  if (sharedEnabled) {
    return <Page>The store requests view runs with login switched off for now. Start the app without SHARED_DB=1.</Page>;
  }
  if (data.status === "loading") return <Page>Loading…</Page>;
  if (!ready) return <Page>No data loaded yet. Upload the Excel file on the Vendors page first.</Page>;
  if (!all || !shown) return <Page>The data date could not be worked out. Set it in Settings, or upload the Excel file again.</Page>;
  if (!ready.stores.length) {
    return <Page>No store list in the saved data (the &quot;Unitwise Sales Contri%&quot; sheet). Upload the multi-brand export on the Vendors page.</Page>;
  }

  const { rows, stores } = shown;
  const setFilter = (f: Partial<RequestFilters>) => {
    setFilters((cur) => ({ ...cur, ...f }));
    setLimit(PAGE);
    setOpenCode(null);
  };
  const totals = rows.reduce(
    (t, r) => {
      const storeOver = stores.filter((s) => r.cells[s.code]?.over != null).length;
      return {
        requested: t.requested + r.requested,
        suggested: t.suggested + r.suggested,
        overRows: t.overRows + (r.over !== null || storeOver > 0 ? 1 : 0),
        overUnits: t.overUnits + (r.over ?? 0),
      };
    },
    { requested: 0, suggested: 0, overRows: 0, overUnits: 0 },
  );
  const submitted = stores.filter((s) => s.submittedAt).length;
  const anyFilter = JSON.stringify(filters) !== JSON.stringify(NO_REQUEST_FILTERS);
  const leeway = Math.round((OVER_LIMIT - 1) * 100);

  const download = () => {
    const blob = new Blob([requestsCsv(rows, stores)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `store-requests-${new Date().toISOString().slice(0, 10)}.csv`;
    // On the page and freed a moment later: some browsers cancel the download otherwise.
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Rows with a collection header each time the collection changes.
  const visible = rows.slice(0, limit);
  const groupTotals = new Map<string, { requested: number; suggested: number; items: number }>();
  for (const r of rows) {
    const g = groupTotals.get(r.collection) ?? { requested: 0, suggested: 0, items: 0 };
    groupTotals.set(r.collection, { requested: g.requested + r.requested, suggested: g.suggested + r.suggested, items: g.items + 1 });
  }
  const select = "rounded-md border border-zinc-300 px-2 py-1.5";
  const picked = (v: string) => (v ? "border-violet-400 bg-violet-50 text-violet-900" : "");

  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-violet-700">Commercial</p>
          <h1 className="mt-1 text-2xl font-bold text-zinc-900">Store requests</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Data as of{" "}
            <span className="font-medium text-zinc-700">{dataDate?.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span> ·{" "}
            {ready.meta.label}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1 text-zinc-600">
            Suggestion for (weeks)
            <input
              type="number"
              min={1}
              max={52}
              value={windowWeeks}
              onChange={(e) => setWindowWeeks(Math.min(52, Math.max(1, Math.round(Number(e.target.value) || 1))))}
              className="w-24 rounded-md border border-zinc-300 px-2 py-1.5"
            />
          </label>
          <button
            onClick={download}
            disabled={!rows.length}
            className="rounded-md bg-violet-700 px-3 py-1.5 font-medium text-white hover:bg-violet-800 disabled:opacity-40"
            title="Download the table as shown (with the filters) as a CSV file that opens in Excel"
          >
            Export to Excel
          </button>
        </div>
      </header>

      <p className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
        Requests are saved in the browser where they were typed. This page shows the requests entered on this computer and browser, until the shared
        database is turned on.
      </p>

      {all.stores.length === 0 ? (
        <p className="mt-8 text-sm text-zinc-600">
          {all.covered > 0
            ? `The warehouse covers all ${all.covered} store request${all.covered === 1 ? "" : "s"}: nothing to order for now.`
            : "No store has entered a request yet. Stores enter their quantities on the Store demand page."}
        </p>
      ) : (
        <>
          <section className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile
              label="Stores"
              value={num(stores.length)}
              sub={`${submitted} submitted · ${stores.length - submitted} still drafting`}
              active={false}
              hint="Clear the filters"
              onClick={() => setFilter(NO_REQUEST_FILTERS)}
            />
            <Tile label="Items requested" value={num(rows.length)} sub="with at least one store request" active={false} hint="Clear the filters" onClick={() => setFilter(NO_REQUEST_FILTERS)} />
            <Tile
              label="Units to Commercial"
              value={num(totals.requested)}
              sub={`vs ${num(totals.suggested)} suggested (${totals.suggested > 0 ? `${totals.requested >= totals.suggested ? "+" : ""}${Math.round((totals.requested / totals.suggested - 1) * 100)}%` : "–"})`}
              tone={totals.requested > totals.suggested * OVER_LIMIT ? "text-red-700" : undefined}
              active={false}
              hint="Clear the filters"
              onClick={() => setFilter(NO_REQUEST_FILTERS)}
            />
            <Tile
              label="Above suggestion"
              value={num(totals.overRows)}
              sub={`items with a request or total over +${leeway}% · ${num(totals.overUnits)} extra units in totals`}
              tone={totals.overRows ? "text-red-700" : undefined}
              active={filters.overOnly}
              hint="Show only items above the suggestion"
              onClick={() => setFilter({ overOnly: !filters.overOnly })}
            />
          </section>

          <section className="mt-6 flex flex-wrap items-end gap-3 text-sm">
            <label className="flex flex-col gap-1 text-zinc-600">
              Item
              <input
                value={filters.search}
                onChange={(e) => setFilter({ search: e.target.value })}
                placeholder="Name, code or collection"
                className={`w-56 ${select} ${picked(filters.search)}`}
              />
            </label>
            <Choice label="Brand" value={filters.brand} all="All brands" options={choices.brands} onChange={(v) => setFilter({ brand: v })} className={`${select} ${picked(filters.brand)}`} />
            <Choice label="Vendor" value={filters.vendor} all="All vendors" options={choices.vendors} onChange={(v) => setFilter({ vendor: v })} className={`${select} max-w-56 ${picked(filters.vendor)}`} />
            <label className="flex flex-col gap-1 text-zinc-600">
              Store
              <select value={filters.store} onChange={(e) => setFilter({ store: e.target.value })} className={`${select} max-w-64 ${picked(filters.store)}`}>
                <option value="">All stores</option>
                {all.stores.filter((s) => !filters.segment || s.segment === filters.segment || s.code === filters.store).map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </select>
            </label>
            <Choice
              label="Store type"
              value={filters.segment}
              all="All types"
              options={choices.segments}
              // A store of another type would leave nothing to show: the store choice is cleared.
              onChange={(v) => setFilter({ segment: v, store: v && all.stores.find((s) => s.code === filters.store)?.segment !== v ? "" : filters.store })} className={`${select} ${picked(filters.segment)}`} />
            <label className="flex items-center gap-2 pb-2 text-zinc-600">
              <input type="checkbox" checked={filters.overOnly} onChange={(e) => setFilter({ overOnly: e.target.checked })} />
              Only above suggestion
            </label>
            {anyFilter && (
              <button onClick={() => setFilter(NO_REQUEST_FILTERS)} className="pb-2 font-medium text-violet-700 underline hover:text-violet-900">
                Clear filters
              </button>
            )}
          </section>

          <p className="mt-3 text-xs text-zinc-500">
            Warehouse first: each store&apos;s need is covered from the warehouse stock (estimated) where possible; only the rest comes here.
            Suggested = each store&apos;s suggestion for {windowWeeks} weeks (as on the Store demand page) minus the warehouse stock, added up over the
            stores that asked. Red = more than {leeway}% above that, with the extra units. Click an item for each store&apos;s need and reason.
            {all.covered > 0 && ` ${all.covered} store request${all.covered === 1 ? " is" : "s are"} covered by the warehouse in full and not shown.`}
            {all.unlisted > 0 && ` ${all.unlisted} request${all.unlisted === 1 ? " is" : "s are"} for items or stores no longer in the file and not shown.`}
          </p>

          {rows.length === 0 ? (
            <p className="mt-6 text-sm text-zinc-600">No requests match these filters.</p>
          ) : (
            <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200 bg-white">
              <table className="w-full text-sm">
                <thead className="bg-zinc-50 text-xs text-zinc-500">
                  <tr>
                    <th className="sticky left-0 z-10 bg-zinc-50 px-3 py-2 text-left font-semibold">Item</th>
                    <th className="px-3 py-2 text-right font-semibold" title="The stores' suggestions minus the warehouse stock">
                      Suggested
                    </th>
                    <th className="px-3 py-2 text-right font-semibold" title="What the warehouse can't cover">
                      To Commercial
                    </th>
                    {stores.map((s) => (
                      <th key={s.code} className="whitespace-nowrap px-3 py-2 text-right font-semibold" title={`${s.name} · ${s.segment || "no type"}`}>
                        <span className="block">{s.code}</span>
                        <span className={`block font-normal ${s.submittedAt ? "text-emerald-700" : "text-zinc-400"}`}>
                          {s.submittedAt ? "submitted" : "draft"}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r, i) => {
                    const newGroup = i === 0 || visible[i - 1].collection !== r.collection;
                    const g = groupTotals.get(r.collection)!;
                    return (
                      <Fragment key={r.code}>
                        {newGroup && (
                          <tr className="border-t border-zinc-200 bg-violet-50/60 text-xs">
                            <td className="sticky left-0 bg-violet-50 px-3 py-1.5 font-semibold text-violet-900">
                              {r.collection ? `Collection ${r.collection}` : "No collection"} · {g.items} item{g.items === 1 ? "" : "s"}
                            </td>
                            <td className="px-3 py-1.5 text-right tabular-nums text-violet-900">{num(g.suggested)}</td>
                            <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-violet-900">{num(g.requested)}</td>
                            <td colSpan={stores.length} />
                          </tr>
                        )}
                        <Row row={r} stores={stores} open={openCode === r.code} onToggle={() => setOpenCode(openCode === r.code ? null : r.code)} />
                      </Fragment>
                    );
                  })}
                </tbody>
                <tfoot className="border-t-2 border-zinc-300 bg-zinc-50 font-semibold">
                  <tr>
                    <td className="sticky left-0 bg-zinc-50 px-3 py-2">Total · {num(rows.length)} items</td>
                    <td className="px-3 py-2 text-right tabular-nums">{num(totals.suggested)}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${totals.requested > totals.suggested * OVER_LIMIT ? "text-red-700" : ""}`}>
                      {num(totals.requested)}
                    </td>
                    {stores.map((s) => (
                      <td key={s.code} className="px-3 py-2 text-right tabular-nums">
                        {num(rows.reduce((t, r) => t + (r.cells[s.code]?.requested ?? 0), 0))}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          {rows.length > limit && (
            <button onClick={() => setLimit(limit + PAGE)} className="mt-3 text-sm font-medium text-violet-700 underline hover:text-violet-900">
              Show {Math.min(PAGE, rows.length - limit)} more of {num(rows.length - limit)}
            </button>
          )}
        </>
      )}
    </main>
  );
}

function Row({ row: r, stores, open, onToggle }: { row: RequestRow; stores: { code: string; name: string }[]; open: boolean; onToggle: () => void }) {
  const over = (x: number | null) => (x !== null ? "bg-red-50 font-semibold text-red-700" : "");
  const asked = stores.filter((s) => r.cells[s.code]);
  return (
    <>
      <tr onClick={onToggle} className={`group cursor-pointer border-t border-zinc-100 hover:bg-violet-50/40 ${open ? "bg-violet-50/40" : ""}`}>
        <td className={`sticky left-0 px-3 py-2 group-hover:bg-violet-50 ${open ? "bg-violet-50" : "bg-white"}`}>
          <span className="flex items-start gap-1.5">
            <span className="text-zinc-400">{open ? "▾" : "▸"}</span>
            <span className="w-56 min-w-0 sm:w-72">
              <span className="block truncate font-medium text-zinc-900" title={r.name}>
                {r.name}
              </span>
              <span className="block text-xs text-zinc-500">
                {r.code} · {r.brand} · {r.vendor}
              </span>
            </span>
          </span>
        </td>
        <td className="px-3 py-2 text-right tabular-nums text-zinc-600">{num(r.suggested)}</td>
        <td className={`px-3 py-2 text-right tabular-nums ${over(r.over) || "font-semibold"}`}>
          {num(r.requested)}
          {r.over !== null && <span className="block text-xs font-normal">+{num(r.over)} over</span>}
        </td>
        {stores.map((s) => {
          const c = r.cells[s.code];
          return (
            <td
              key={s.code}
              className={`px-3 py-2 text-right tabular-nums ${c ? over(c.over) : "text-zinc-300"}`}
              title={
                c
                  ? `${s.name}: needs ${num(c.need)}, ${num(c.fromWarehouse)} from the warehouse, ${num(c.requested)} to Commercial (suggested ${num(c.suggested)})${c.note ? ` · ${c.note}` : ""}`
                  : `${s.name}: nothing to Commercial`
              }
            >
              {c ? num(c.requested) : "–"}
              {c?.over != null && <span className="block text-xs font-normal">+{num(c.over)}</span>}
            </td>
          );
        })}
      </tr>
      {open && (
        <tr className="border-t border-violet-100 bg-violet-50/30">
          <td colSpan={3 + stores.length} className="px-3 py-3">
            <table className="text-xs">
              <thead className="text-zinc-500">
                <tr>
                  <th className="pr-6 text-left font-semibold">Store</th>
                  <th className="pr-6 text-right font-semibold">Needs</th>
                  <th className="pr-6 text-right font-semibold">From warehouse</th>
                  <th className="pr-6 text-right font-semibold">Suggested</th>
                  <th className="pr-6 text-right font-semibold">To Commercial</th>
                  <th className="pr-6 text-right font-semibold">Over by</th>
                  <th className="text-left font-semibold">Reason</th>
                </tr>
              </thead>
              <tbody>
                {asked.map((s) => {
                  const c = r.cells[s.code];
                  return (
                    <tr key={s.code}>
                      <td className="py-0.5 pr-6 text-zinc-700">
                        {s.code} · {s.name}
                      </td>
                      <td className="py-0.5 pr-6 text-right tabular-nums">{num(c.need)}</td>
                      <td className="py-0.5 pr-6 text-right tabular-nums text-emerald-700">{num(c.fromWarehouse)}</td>
                      <td className="py-0.5 pr-6 text-right tabular-nums">{num(c.suggested)}</td>
                      <td className={`py-0.5 pr-6 text-right tabular-nums ${c.over !== null ? "font-semibold text-red-700" : ""}`}>{num(c.requested)}</td>
                      <td className="py-0.5 pr-6 text-right tabular-nums text-red-700">{c.over !== null ? `+${num(c.over)}` : ""}</td>
                      <td className="py-0.5 text-zinc-600">{c.note || <span className="text-zinc-400">–</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </td>
        </tr>
      )}
    </>
  );
}

function Choice({
  label,
  value,
  all,
  options,
  onChange,
  className,
}: {
  label: string;
  value: string;
  all: string;
  options: string[];
  onChange: (v: string) => void;
  className: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-zinc-600">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)} className={className}>
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

function Tile({
  label,
  value,
  sub,
  tone,
  active,
  hint,
  onClick,
}: {
  label: string;
  value: string;
  sub: string;
  tone?: string;
  active: boolean;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      title={hint}
      className={`rounded-lg border bg-white p-4 text-left transition hover:border-violet-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-violet-600 ${active ? "border-violet-600 ring-2 ring-violet-200" : "border-zinc-200"}`}
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${tone ?? "text-zinc-900"}`}>{value}</p>
      <p className="mt-1 text-xs text-zinc-500">{sub}</p>
    </button>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 text-sm text-zinc-600 sm:px-6">{children}</main>;
}
