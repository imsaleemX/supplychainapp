"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { sellThrough } from "@/lib/cover";
import { resolveDataDate } from "@/lib/settings";
import { nextSort, sortByNumber } from "@/lib/sort";
import { useData, useOrders, useSettings } from "@/lib/store";
import { openOrdersFor, rankItems, summariseVendors, type RankedItem } from "@/lib/vendors";
import ItemPanel, { ActionBadge } from "../item-panel";
import { ITEM_SORT_VALUE, percent, SortHeader, type ItemSort, type ItemSortKey } from "../sort-header";

const PAGE_SIZE = 100;
const num = (n: number) => Math.round(n).toLocaleString("en-US");

/** Sell-through bands used by the filter chips and the tiles. */
type Band = "all" | "high" | "medium" | "low";
const BANDS: { key: Band; label: string; hint: string }[] = [
  { key: "all", label: "All", hint: "" },
  { key: "high", label: "High (70%+)", hint: "selling through well: watch stock" },
  { key: "medium", label: "Medium (30–70%)", hint: "" },
  { key: "low", label: "Low (under 30%)", hint: "slow: too much stock for what sells" },
];
const inBand = (v: number | null, band: Band) =>
  band === "all" ||
  (v !== null && (band === "high" ? v >= 0.7 : band === "medium" ? v >= 0.3 && v < 0.7 : v < 0.3));

/**
 * Sell-through tab (owner's request): units sold in 2026 ÷ (units sold in 2026
 * + units in stock), for every item, sorted high to low by default.
 */
export default function SellThroughView() {
  const data = useData();
  const settings = useSettings();
  const orders = useOrders();
  const [band, setBand] = useState<Band>("all");
  const [vendor, setVendor] = useState("All");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [sort, setSort] = useState<ItemSort>({ key: "sellThrough", dir: "desc" });
  const [openKey, setOpenKey] = useState<string | null>(null);
  const closeItem = useCallback(() => setOpenKey(null), []);

  const dataDate = data.status === "ready" ? resolveDataDate(settings, data.meta.uploadDate) : null;

  // Every item that has something to sell (stock or sales in 2026), with its plan.
  const all = useMemo(() => {
    if (data.status !== "ready" || !dataDate) return [];
    const { vendors } = summariseVendors(data.items, settings, dataDate, openOrdersFor(data.items, orders).onOrder);
    return vendors.flatMap((v) => rankItems(v.items, settings.orderCoverWeeks)).filter((r) => sellThrough(r.item) !== null);
  }, [data, settings, dataDate, orders]);

  const vendors = useMemo(() => [...new Set(all.map((r) => r.item.vendor))].sort(), [all]);
  const inVendor = useMemo(() => all.filter((r) => vendor === "All" || r.item.vendor === vendor), [all, vendor]);

  // Overall sell-through = total sold ÷ (total sold + total stock), for the vendor chosen.
  const totals = useMemo(() => {
    const sold = inVendor.reduce((t, r) => t + Math.max(r.item.qty26, 0), 0);
    const stock = inVendor.reduce((t, r) => t + Math.max(r.item.stockQty, 0), 0);
    const count = (b: Band) => inVendor.filter((r) => inBand(sellThrough(r.item), b)).length;
    return { sold, stock, overall: sold + stock > 0 ? sold / (sold + stock) : null, high: count("high"), medium: count("medium"), low: count("low") };
  }, [inVendor]);

  const q = search.trim().toLowerCase();
  const rows = useMemo(() => {
    const found = inVendor.filter(
      (r) =>
        inBand(sellThrough(r.item), band) &&
        (!q || r.item.name.toLowerCase().includes(q) || r.item.code.toLowerCase().includes(q)),
    );
    return sort ? sortByNumber(found, ITEM_SORT_VALUE[sort.key], sort.dir) : found;
  }, [inVendor, band, q, sort]);

  const open: RankedItem | null = openKey === null ? null : (all.find((r) => r.key === openKey) ?? null);
  const onSort = (key: ItemSortKey) => {
    setSort((s) => nextSort(s, key));
    setLimit(PAGE_SIZE);
  };
  const pickBand = (b: Band) => {
    setBand((cur) => (cur === b ? "all" : b));
    setLimit(PAGE_SIZE);
  };

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-widest text-violet-700">Supply Chain Manager</p>
        <h1 className="mt-1 text-2xl font-bold text-zinc-900">Sell-through</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Sell-through = units sold in 2026 ÷ (units sold in 2026 + units in stock). High means most of what was available
          has sold; low means stock is sitting.
        </p>
      </header>

      {data.status === "loading" && <p className="mt-6 text-sm text-zinc-500">Loading…</p>}
      {data.status === "empty" && (
        <p className="mt-6 rounded-lg border border-dashed border-zinc-300 bg-white p-6 text-center text-sm text-zinc-600">
          Upload the Excel on the <Link href="/" className="text-violet-700 hover:underline">Vendors</Link> page to see sell-through.
        </p>
      )}

      {data.status === "ready" && (
        <>
          <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile
              label={vendor === "All" ? "Overall sell-through" : "Vendor sell-through"}
              value={percent(totals.overall)}
              sub={`${num(totals.sold)} sold ÷ (${num(totals.sold)} + ${num(totals.stock)} in stock)`}
              active={band === "all"}
              onClick={() => pickBand("all")}
            />
            <Tile label="High (70%+)" value={num(totals.high)} sub="items selling through well: watch stock" tone="text-emerald-700" active={band === "high"} onClick={() => pickBand("high")} />
            <Tile label="Medium (30–70%)" value={num(totals.medium)} sub="items" tone="text-amber-700" active={band === "medium"} onClick={() => pickBand("medium")} />
            <Tile label="Low (under 30%)" value={num(totals.low)} sub="slow items: too much stock for what sells" tone="text-red-700" active={band === "low"} onClick={() => pickBand("low")} />
          </section>

          <section className="mt-6 rounded-lg border border-zinc-200 bg-white">
            <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 p-3">
              {BANDS.map((b) => (
                <button
                  key={b.key}
                  onClick={() => pickBand(b.key)}
                  aria-pressed={band === b.key}
                  title={b.hint || undefined}
                  className={`rounded-full border px-3 py-1 text-sm ${
                    band === b.key ? "border-violet-700 bg-violet-700 text-white" : "border-zinc-300 text-zinc-600 hover:bg-zinc-50"
                  }`}
                >
                  {b.label}
                </button>
              ))}
              <select
                aria-label="Vendor"
                value={vendor}
                onChange={(e) => {
                  setVendor(e.target.value);
                  setLimit(PAGE_SIZE);
                }}
                className="ml-auto max-w-64 rounded-md border border-zinc-300 px-2 py-1.5 text-sm"
              >
                <option>All</option>
                {vendors.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              <input
                placeholder="Search item or code"
                aria-label="Search items"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setLimit(PAGE_SIZE);
                }}
                className="w-56 rounded-md border border-zinc-300 px-3 py-1.5 text-sm"
              />
              <span className="text-sm text-zinc-500">{num(rows.length)} items</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Item</th>
                    <th className="px-3 py-2 font-medium">Vendor</th>
                    <SortHeader label="Sold 2026" sortKey="sold" sort={sort} onSort={onSort} />
                    <SortHeader label="Stock" sortKey="stock" sort={sort} onSort={onSort} />
                    <SortHeader label="Sell-through" sortKey="sellThrough" sort={sort} onSort={onSort} align="left" />
                    <SortHeader label="Units / week" sortKey="weekly" sort={sort} onSort={onSort} />
                    <th className="px-3 py-2 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {rows.slice(0, limit).map((r) => {
                    const st = sellThrough(r.item);
                    return (
                      <tr key={r.key} onClick={() => setOpenKey(r.key)} className={`cursor-pointer hover:bg-violet-50 ${open?.key === r.key ? "bg-violet-50" : ""}`}>
                        <td className="max-w-80 px-3 py-2">
                          <div className="truncate text-zinc-900" title={r.item.name}>{r.item.name}</div>
                          <div className="font-mono text-xs text-zinc-400">{r.item.code}</div>
                        </td>
                        <td className="max-w-48 px-3 py-2">
                          <Link
                            href={`/?vendor=${encodeURIComponent(r.item.vendor)}`}
                            onClick={(e) => e.stopPropagation()}
                            className="block truncate text-violet-700 hover:underline"
                            title={r.item.vendor}
                          >
                            {r.item.vendor}
                          </Link>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{num(r.item.qty26)}</td>
                        <td className={`px-3 py-2 text-right tabular-nums ${r.item.stockQty <= 0 ? "text-red-700" : ""}`}>{num(r.item.stockQty)}</td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            <div className="h-2 w-28 shrink-0 rounded-full bg-zinc-100">
                              <div
                                className={`h-2 rounded-full ${st === null ? "" : st >= 0.7 ? "bg-emerald-500" : st >= 0.3 ? "bg-amber-400" : "bg-red-400"}`}
                                style={{ width: `${(st ?? 0) * 100}%` }}
                              />
                            </div>
                            <span className="w-10 text-right font-semibold tabular-nums">{percent(st)}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.plan.weeklyDemand ? r.plan.weeklyDemand.toFixed(1) : "–"}</td>
                        <td className="px-3 py-2">
                          <ActionBadge r={r} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {rows.length === 0 && <p className="p-8 text-center text-sm text-zinc-500">No items match.</p>}
            </div>
            {rows.length > limit && (
              <button onClick={() => setLimit((l) => l + PAGE_SIZE)} className="w-full border-t border-zinc-200 py-2 text-sm text-violet-700 hover:bg-zinc-50">
                Show more ({num(rows.length - limit)} left)
              </button>
            )}
          </section>
        </>
      )}

      {open && dataDate && <ItemPanel r={open} dataDate={dataDate} onClose={closeItem} />}
    </main>
  );
}

function Tile(props: { label: string; value: string; sub: string; tone?: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={props.onClick}
      aria-pressed={props.active}
      className={`rounded-lg border bg-white p-4 text-left transition hover:border-violet-400 ${props.active ? "border-violet-500 ring-2 ring-violet-200" : "border-zinc-200"}`}
    >
      <div className="text-xs font-medium uppercase tracking-wide text-zinc-500">{props.label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${props.tone ?? "text-zinc-900"}`}>{props.value}</div>
      <div className="mt-1 text-xs text-zinc-500">{props.sub}</div>
    </button>
  );
}
