"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  analyse,
  isEmptyItem,
  DEFAULT_SETTINGS,
  STATUS_HELP,
  STATUS_ORDER,
  type Analysed,
  type Settings,
  type Status,
} from "@/lib/cover";
import { isoToDate, leadTimeFor, resolveDataDate } from "@/lib/settings";
import { clearUpload, isBuiltInData, sharedEnabled, uploadExcel, useData, useOrders, useSettings } from "@/lib/store";
import { openOrdersFor, rankItems, rowKeys, summariseVendors, type RankedItem } from "@/lib/vendors";
import { findCollections, groupRows, sumRows, type Summed } from "@/lib/groups";
import GroupPanel from "../group-panel";
import ItemPanel from "../item-panel";

const STORE_SETTINGS = "cover-dashboard:settings";
const PAGE_SIZE = 100;

const STATUS_STYLE: Record<Status, string> = {
  "Out of stock": "bg-red-600 text-white",
  "Replenish fast": "bg-red-100 text-red-800",
  "Order now": "bg-amber-100 text-amber-800",
  Healthy: "bg-emerald-100 text-emerald-800",
  Overstock: "bg-sky-100 text-sky-800",
  Liquidate: "bg-violet-100 text-violet-800",
  "No activity": "bg-zinc-100 text-zinc-600",
};

const money = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const compact = (n: number) =>
  n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
const weeks = (n: number | null) =>
  n === null ? "–" : n > 999 ? "999+" : n.toFixed(1);

type SortKey =
  | "name"
  | "vendor"
  | "stockQty"
  | "stockValue"
  | "monthlySales"
  | "spotCover"
  | "forwardCover"
  | "status";

export default function Dashboard() {
  const data = useData();
  const loading = data.status === "loading";
  const items = data.status === "ready" ? data.items : null;
  const brandMonths = data.status === "ready" ? data.brandMonths : null;
  const source = data.status === "ready" ? data.meta.label : "";
  const error = data.status !== "loading" ? (data.error ?? "") : "";
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  // Lead time comes from each vendor's country in Settings, like the rest of the app.
  const appSettings = useSettings();
  // "Sales Cost MTD" runs from day 1 of the month to the "data as of" date,
  // so its number of days is that date's day of the month (same as the item panel).
  const dataDate = data.status === "ready" ? resolveDataDate(appSettings, data.meta.uploadDate) : null;
  const mtdDays = dataDate ? isoToDate(dataDate).getUTCDate() : DEFAULT_SETTINGS.mtdDays;
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const [search, setSearch] = useState("");
  const [vendor, setVendor] = useState("All");
  const [statuses, setStatuses] = useState<Status[]>([
    "Out of stock",
    "Replenish fast",
    "Order now",
  ]);
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({
    key: "forwardCover",
    asc: true,
  });
  const [limit, setLimit] = useState(PAGE_SIZE);

  // Load this dashboard's own cover settings once, in the browser.
  useEffect(() => {
    const saved = localStorage.getItem(STORE_SETTINGS);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading browser storage after mount
    if (saved) setSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(saved) });
    setSettingsLoaded(true);
  }, []);

  useEffect(() => {
    if (settingsLoaded) localStorage.setItem(STORE_SETTINGS, JSON.stringify(settings));
  }, [settings, settingsLoaded]);

  const analysed = useMemo(() => {
    const list = items ?? [];
    // Row keys are worked out on the full list, the same way as on the Vendors page.
    const keys = rowKeys(list);
    return (
      list
        .map((i, index) => ({
          ...analyse(i, { ...settings, mtdDays, leadTimeWeeks: leadTimeFor(i.vendor, appSettings).weeks }),
          key: keys[index],
        }))
        // Items with no stock and no sales are hidden (owner's request).
        .filter((a) => !isEmptyItem(a))
    );
  }, [items, settings, appSettings, mtdDays]);

  // The same per-item plan as the Vendors page, so a row opens the same item
  // panel (yearly sales chart, forecast, order suggestion, open to buy).
  const orders = useOrders();
  const rankedByKey = useMemo(() => {
    const map = new Map<string, RankedItem>();
    if (!items || !dataDate) return map;
    const { vendors } = summariseVendors(items, appSettings, dataDate, openOrdersFor(items, orders).onOrder, brandMonths);
    for (const v of vendors) for (const r of rankItems(v.items, appSettings.orderCoverWeeks)) map.set(r.key, r);
    return map;
  }, [items, appSettings, dataDate, orders, brandMonths]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const closeItem = useCallback(() => setOpenKey(null), []);
  const openItem = openKey === null ? null : (rankedByKey.get(openKey) ?? null);
  // Collections (SKUs of one design, found from the item name): the one shown
  // in the side panel and the ones opened up in the table.
  const [openGroupKey, setOpenGroupKey] = useState<string | null>(null);
  const closeGroup = useCallback(() => setOpenGroupKey(null), []);
  const openItemFromGroup = useCallback((key: string) => {
    setOpenGroupKey(null);
    setOpenKey(key);
  }, []);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggleExpanded = (key: string) =>
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const counts = useMemo(() => {
    const c = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0])) as Record<Status, number>;
    for (const a of analysed) c[a.status]++;
    return c;
  }, [analysed]);

  const vendors = useMemo(
    () => [...new Set(analysed.map((a) => a.vendor))].sort(),
    [analysed],
  );

  const totals = useMemo(() => {
    const stock = analysed.reduce((s, a) => s + Math.max(a.stockValue, 0), 0);
    const weekly = analysed.reduce((s, a) => s + a.weeklySales, 0);
    const liquidate = analysed
      .filter((a) => a.status === "Liquidate")
      .reduce((s, a) => s + a.stockValue, 0);
    return { stock, weekly, liquidate, cover: weekly > 0 ? stock / weekly : null };
  }, [analysed]);

  const urgentByVendor = useMemo(() => {
    const m = new Map<string, { urgent: number; order: number; sales: number }>();
    for (const a of analysed) {
      const urgent = a.status === "Out of stock" || a.status === "Replenish fast";
      const order = a.status === "Order now";
      if (!urgent && !order) continue;
      const v = m.get(a.vendor) ?? { urgent: 0, order: 0, sales: 0 };
      if (urgent) v.urgent++;
      if (order) v.order++;
      v.sales += a.monthlySales;
      m.set(a.vendor, v);
    }
    return [...m.entries()].sort(
      (a, b) => b[1].urgent - a[1].urgent || b[1].sales - a[1].sales,
    );
  }, [analysed]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = analysed.filter(
      (a) =>
        // No status chip turned on means no status filter (show every status).
        (statuses.length === 0 || statuses.includes(a.status)) &&
        (vendor === "All" || a.vendor === vendor) &&
        (!q || a.name.toLowerCase().includes(q) || a.code.includes(q)),
    );
    const dir = sort.asc ? 1 : -1;
    const val = (a: Analysed): number | string => {
      if (sort.key === "status") return STATUS_ORDER.indexOf(a.status);
      const v = a[sort.key];
      return v === null ? Infinity : v;
    };
    return list.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      if (x === y) return b.monthlySales - a.monthlySales;
      return (x < y ? -1 : 1) * dir;
    });
  }, [analysed, statuses, vendor, search, sort]);

  // Items of one collection are shown as one row; the totals row adds up everything listed.
  // Each item's collection (product line) is worked out from all items, so it
  // does not change when the filters change.
  const collectionOf = useMemo(() => findCollections(analysed), [analysed]);
  const tableRows = useMemo(() => groupRows(rows, collectionOf), [rows, collectionOf]);
  const groupCount = tableRows.filter((r) => r.kind === "group").length;
  const listTotal = useMemo(() => sumRows(rows, mtdDays), [rows, mtdDays]);
  const openGroupRow = tableRows.find((r) => r.kind === "group" && r.key === openGroupKey);
  const openGroup =
    openGroupRow && openGroupRow.kind === "group"
      ? {
          ...openGroupRow,
          ranked: openGroupRow.members.map((m) => rankedByKey.get(m.key)).filter((r): r is RankedItem => !!r),
        }
      : null;

  function itemRow(a: (typeof rows)[number], inGroup = false) {
    return (
      <tr
        key={a.key}
        onClick={() => setOpenKey(a.key)}
        title="Show yearly sales and details"
        className={`cursor-pointer hover:bg-violet-50 ${openKey === a.key ? "bg-violet-50" : ""}`}
      >
        <td className={`max-w-80 py-2 pr-3 ${inGroup ? "pl-10" : "pl-3"}`}>
          <div className="truncate text-zinc-900" title={a.name}>{a.name}</div>
          <div className="font-mono text-xs text-zinc-400">{a.code}</div>
        </td>
        <td className="max-w-48 truncate px-3 py-2 text-zinc-600" title={a.vendor}>{a.vendor}</td>
        <td className={`px-3 py-2 text-right tabular-nums ${a.stockQty < 0 ? "text-red-600" : ""}`}>{money(a.stockQty)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{money(a.stockValue)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{money(a.monthlySales)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{weeks(a.spotCover)}</td>
        <td className="px-3 py-2 text-right font-semibold tabular-nums">{weeks(a.forwardCover)}</td>
        <td className="px-3 py-2">
          <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[a.status]}`}>{a.status}</span>
        </td>
      </tr>
    );
  }

  function toggleStatus(s: Status, only = false) {
    setLimit(PAGE_SIZE);
    setStatuses((cur) =>
      only ? [s] : cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s],
    );
  }

  function header(key: SortKey, label: string, right = false) {
    const active = sort.key === key;
    return (
      <th
        className={`cursor-pointer select-none whitespace-nowrap px-3 py-2 font-medium ${right ? "text-right" : "text-left"}`}
        onClick={() => setSort({ key, asc: active ? !sort.asc : key === "name" || key === "vendor" || key === "forwardCover" || key === "spotCover" })}
      >
        {label}
        {active ? (sort.asc ? " ▲" : " ▼") : ""}
      </th>
    );
  }

  function exportCsv() {
    const head = ["Item Code", "Item", "Vendor", "Stock Qty", "Stock Value", "Monthly Sales Cost", "Spot Cover (wks)", "Forward Cover (wks)", "Status"];
    const esc = (v: unknown) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = rows.map((a) =>
      [a.code, a.name, a.vendor, a.stockQty, a.stockValue.toFixed(2), a.monthlySales.toFixed(2), weeks(a.spotCover), weeks(a.forwardCover), a.status]
        .map(esc)
        .join(","),
    );
    const blob = new Blob([[head.map(esc).join(","), ...lines].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "replenishment.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  const setNum = (key: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setSettings((s) => ({ ...s, [key]: Math.max(0, Number(e.target.value) || 0) }));

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-violet-700">
            Commercial intelligence
          </p>
          <h1 className="mt-1 text-2xl font-bold text-zinc-900">All items: stock cover</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {loading ? "Loading…" : source ? `Data: ${source}` : "No data loaded yet"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="cursor-pointer rounded-md bg-violet-700 px-4 py-2 text-sm font-medium text-white hover:bg-violet-800">
            Upload Excel
            <input
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && uploadExcel(e.target.files[0])}
            />
          </label>
          {source && !isBuiltInData(source) && !sharedEnabled && (
            <button onClick={clearUpload} className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-100">
              Clear upload
            </button>
          )}
        </div>
      </header>

      {error && (
        <p className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>
      )}

      {!loading && !items && (
        <div className="mt-10 rounded-lg border border-dashed border-zinc-300 bg-white p-10 text-center text-zinc-600">
          <p className="font-medium text-zinc-900">Upload your sales & stock Excel to start.</p>
          <p className="mt-2 text-sm">
            Needed columns: Item, Stock Value, Average Sales Cost 90 Days. Optional: Item Code, Vendor,
            STK Qty, Sales Cost MTD.
          </p>
        </div>
      )}

      {items && (
        <>
          {/* Settings */}
          <section className="mt-6 grid gap-3 rounded-lg border border-zinc-200 bg-white p-4 text-sm sm:grid-cols-4">
            <Setting label="Minimum cover (weeks)" hint="Below this: replenish fast" value={settings.minCoverWeeks} onChange={setNum("minCoverWeeks")} />
            <div>
              <span className="font-medium text-zinc-800">Lead time</span>
              <p className="mt-1 rounded-md bg-zinc-50 px-2 py-1.5 text-zinc-600">Per vendor country</p>
              <Link href="/settings" className="mt-1 block text-xs text-violet-700 hover:underline">Change in Settings</Link>
            </div>
            <Setting label="Overstock above (weeks)" hint="More cover than this is overstock" value={settings.overstockWeeks} onChange={setNum("overstockWeeks")} />
            <div>
              <span className="font-medium text-zinc-800">Days in &apos;Sales Cost MTD&apos;</span>
              <p className="mt-1 rounded-md bg-zinc-50 px-2 py-1.5 text-zinc-600">{mtdDays} (from the data date)</p>
              <Link href="/settings" className="mt-1 block text-xs text-violet-700 hover:underline">Change the data date in Settings</Link>
            </div>
          </section>

          {/* KPI tiles */}
          <section className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile
              label="Stock value at cost"
              value={compact(totals.stock)}
              sub={`${analysed.length.toLocaleString()} items · ${vendors.length} vendors`}
              hint="Show every item, biggest stock value first"
              onClick={() => {
                setStatuses([...STATUS_ORDER]);
                setSort({ key: "stockValue", asc: false });
                setLimit(PAGE_SIZE);
              }}
            />
            <Tile
              label="Overall forward cover"
              value={`${weeks(totals.cover)} wks`}
              sub={`Monthly sales cost ${compact(totals.weekly * (90 / 7) / 3)}`}
              hint="Show every item, lowest forward cover first"
              onClick={() => {
                setStatuses([...STATUS_ORDER]);
                setSort({ key: "forwardCover", asc: true });
                setLimit(PAGE_SIZE);
              }}
            />
            <Tile label="Replenish fast" value={(counts["Out of stock"] + counts["Replenish fast"]).toLocaleString("en-US")} sub={`${counts["Out of stock"]} out of stock · ${counts["Replenish fast"]} under ${settings.minCoverWeeks} wks`} tone="red" hint="Show only items out of stock or under the minimum cover" onClick={() => setStatuses(["Out of stock", "Replenish fast"])} />
            <Tile label="To liquidate" value={counts.Liquidate.toLocaleString("en-US")} sub={`${compact(totals.liquidate)} at cost, no sales in 90 days`} tone="violet" hint="Show only items to liquidate" onClick={() => setStatuses(["Liquidate"])} />
          </section>

          {/* Status chips */}
          <section className="mt-6 flex flex-wrap gap-2">
            {STATUS_ORDER.map((s) => (
              <button
                key={s}
                title={`${STATUS_HELP[s]} — double-click to show only this`}
                onClick={() => toggleStatus(s)}
                onDoubleClick={() => toggleStatus(s, true)}
                className={`rounded-full border px-3 py-1 text-sm transition ${
                  statuses.includes(s) ? `${STATUS_STYLE[s]} border-transparent` : "border-zinc-300 bg-white text-zinc-500"
                }`}
              >
                {s} <span className="font-semibold">{counts[s].toLocaleString("en-US")}</span>
              </button>
            ))}
          </section>

          <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_300px]">
            {/* Item table */}
            <section className="min-w-0 rounded-lg border border-zinc-200 bg-white">
              <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 p-3">
                <input
                  placeholder="Search item or code"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setLimit(PAGE_SIZE); }}
                  className="min-w-48 flex-1 rounded-md border border-zinc-300 px-3 py-1.5 text-sm"
                />
                <select
                  value={vendor}
                  onChange={(e) => {
                    setVendor(e.target.value);
                    // Picking a vendor shows all of its items; the status chips can then narrow it down.
                    if (e.target.value !== "All") setStatuses([...STATUS_ORDER]);
                    setLimit(PAGE_SIZE);
                  }}
                  className="max-w-64 rounded-md border border-zinc-300 px-2 py-1.5 text-sm"
                >
                  <option>All</option>
                  {vendors.map((v) => <option key={v}>{v}</option>)}
                </select>
                <span className="text-sm text-zinc-500">
                  {rows.length.toLocaleString()} items
                  {groupCount > 0 && ` · ${groupCount} ${groupCount === 1 ? "collection" : "collections"}`}
                </span>
                <button onClick={exportCsv} className="ml-auto rounded-md border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-100">
                  Export CSV
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-zinc-50 text-zinc-600">
                    <tr>
                      {header("name", "Item")}
                      {header("vendor", "Vendor")}
                      {header("stockQty", "Stock qty", true)}
                      {header("stockValue", "Stock value", true)}
                      {header("monthlySales", "Sales cost / month", true)}
                      {header("spotCover", "Spot cover (wks)", true)}
                      {header("forwardCover", "Forward cover (wks)", true)}
                      {header("status", "Status")}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {rows.length > 0 && <TotalRow t={listTotal} />}
                    {tableRows.slice(0, limit).map((row) => {
                      if (row.kind === "item") return itemRow(row.item);
                      const t = sumRows(row.members, mtdDays);
                      const open = expanded.has(row.key);
                      const worst = row.members.reduce((w, m) => (STATUS_ORDER.indexOf(m.status) < STATUS_ORDER.indexOf(w) ? m.status : w), row.members[0].status);
                      return (
                        <Fragment key={row.key}>
                          <tr
                            onClick={() => setOpenGroupKey(row.key)}
                            title="Show the collection's yearly sales and details"
                            className={`cursor-pointer bg-zinc-50/60 hover:bg-violet-50 ${openGroupKey === row.key ? "bg-violet-50" : ""}`}
                          >
                            <td className="max-w-80 px-3 py-2">
                              <div className="flex items-center gap-1.5">
                                <button
                                  onClick={(e) => { e.stopPropagation(); toggleExpanded(row.key); }}
                                  aria-label={open ? "Hide the SKUs" : "Show the SKUs"}
                                  title={open ? "Hide the SKUs" : "Show the SKUs"}
                                  className="rounded px-1.5 py-0.5 text-base leading-none text-violet-700 hover:bg-violet-100"
                                >
                                  {open ? "▾" : "▸"}
                                </button>
                                <div className="min-w-0">
                                  <div className="truncate font-semibold text-zinc-900" title={row.name}>{row.name}</div>
                                  <div className="text-xs text-violet-700">Collection · {row.members.length} SKUs</div>
                                </div>
                              </div>
                            </td>
                            <td className="max-w-48 truncate px-3 py-2 text-zinc-600" title={row.vendor}>{row.vendor}</td>
                            <SummedCells t={t} bold />
                            <td className="px-3 py-2">
                              <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[worst]}`} title="The most urgent status among its SKUs">{worst}</span>
                            </td>
                          </tr>
                          {open && row.members.map((a) => itemRow(a, true))}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {tableRows.length > limit && (
                <button onClick={() => setLimit((l) => l + PAGE_SIZE)} className="w-full border-t border-zinc-200 py-2 text-sm text-violet-700 hover:bg-zinc-50">
                  Show more ({tableRows.length - limit} rows left)
                </button>
              )}
              {rows.length === 0 && (
                <div className="p-6 text-center text-sm text-zinc-500">
                  <p>No items match these filters.</p>
                  {statuses.length < STATUS_ORDER.length && (
                    <button onClick={() => setStatuses([...STATUS_ORDER])} className="mt-2 text-violet-700 hover:underline">
                      Show all statuses
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* Vendor summary */}
            <aside className="h-fit rounded-lg border border-zinc-200 bg-white">
              <h2 className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold text-zinc-900">Orders to place, by vendor</h2>
              {urgentByVendor.length === 0 && <p className="p-4 text-sm text-zinc-500">Nothing to order.</p>}
              <ul className="divide-y divide-zinc-100">
                {urgentByVendor.map(([v, c]) => (
                  <li key={v}>
                    <button
                      onClick={() => { setVendor(v); setStatuses(["Out of stock", "Replenish fast", "Order now"]); setLimit(PAGE_SIZE); }}
                      className={`w-full px-4 py-2 text-left text-sm hover:bg-zinc-50 ${vendor === v ? "bg-violet-50" : ""}`}
                    >
                      <div className="truncate font-medium text-zinc-800" title={v}>{v}</div>
                      <div className="mt-0.5 flex gap-2 text-xs">
                        {c.urgent > 0 && <span className="text-red-700">{c.urgent} urgent</span>}
                        {c.order > 0 && <span className="text-amber-700">{c.order} order now</span>}
                        <span className="ml-auto text-zinc-400">{compact(c.sales)}/mo</span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </aside>
          </div>

          <p className="mt-6 text-xs leading-5 text-zinc-500">
            Forward cover = stock value ÷ (90-day sales cost ÷ 12.9 weeks), so sales spikes are averaged out.
            Spot cover = stock value ÷ this month&apos;s sales cost per week ({mtdDays} days in MTD, from the data date).
            Negative stock counts as zero.
          </p>
        </>
      )}
      {openItem && dataDate && <ItemPanel r={openItem} dataDate={dataDate} onClose={closeItem} />}
      {openGroup && dataDate && (
        <GroupPanel
          name={openGroup.name}
          vendor={openGroup.vendor}
          members={openGroup.ranked}
          dataDate={dataDate}
          onClose={closeGroup}
          onOpenItem={openItemFromGroup}
        />
      )}
    </main>
  );
}

function Setting(props: {
  label: string;
  hint: string;
  value: number;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <label className="block">
      <span className="font-medium text-zinc-800">{props.label}</span>
      <input type="number" min={0} value={props.value} onChange={props.onChange} className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5" />
      <span className="mt-1 block text-xs text-zinc-500">{props.hint}</span>
    </label>
  );
}

function Tile(props: {
  label: string;
  value: string;
  sub: string;
  tone?: "red" | "violet";
  hint: string;
  onClick: () => void;
}) {
  const tone =
    props.tone === "red" ? "text-red-700" : props.tone === "violet" ? "text-violet-700" : "text-zinc-900";
  return (
    <button onClick={props.onClick} title={props.hint} className="group rounded-lg border bg-white p-4 text-left transition hover:border-violet-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-violet-600 border-zinc-200">
      <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-zinc-500">
        {props.label}
        <span className="normal-case tracking-normal text-violet-700 opacity-0 transition group-hover:opacity-100">View list →</span>
      </div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${tone}`}>{props.value}</div>
      <div className="mt-1 text-xs text-zinc-500">{props.sub}</div>
    </button>
  );
}

/** Stock qty, stock value, sales cost / month and both covers, added up. */
function SummedCells({ t, bold = false }: { t: Summed; bold?: boolean }) {
  return (
    <>
      <td className={`px-3 py-2 text-right tabular-nums ${t.stockQty < 0 ? "text-red-600" : ""} ${bold ? "font-semibold" : ""}`}>{money(t.stockQty)}</td>
      <td className={`px-3 py-2 text-right tabular-nums ${bold ? "font-semibold" : ""}`}>{money(t.stockValue)}</td>
      <td className={`px-3 py-2 text-right tabular-nums ${bold ? "font-semibold" : ""}`}>{money(t.monthlySales)}</td>
      <td className="px-3 py-2 text-right tabular-nums">{weeks(t.spotCover)}</td>
      <td className="px-3 py-2 text-right font-semibold tabular-nums">{weeks(t.forwardCover)}</td>
    </>
  );
}

/** First row of the table: everything the filters show, added up. */
function TotalRow({ t }: { t: Summed }) {
  return (
    <tr className="bg-violet-50 text-zinc-900">
      <td className="px-3 py-2 font-semibold" colSpan={2}>
        Total · {t.count.toLocaleString()} items
      </td>
      <SummedCells t={t} bold />
      <td className="px-3 py-2" />
    </tr>
  );
}
