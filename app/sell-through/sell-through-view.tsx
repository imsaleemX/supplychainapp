"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { sellThrough } from "@/lib/cover";
import { resolveDataDate } from "@/lib/settings";
import { inBand, totalSellThrough, vendorSellThrough, type Band, type VendorSellThrough } from "@/lib/sellthrough";
import { nextSort, sortByNumber, sortByText, type SortDir } from "@/lib/sort";
import { useData, useOrders, useSettings } from "@/lib/store";
import { openOrdersFor, rankItems, summariseVendors, type RankedItem } from "@/lib/vendors";
import ItemPanel, { ActionBadge } from "../item-panel";
import { OtbCells, OtbHeaders } from "../otb-cells";
import { ITEM_SORT_VALUE, percent, SortHeader, type ItemSortKey } from "../sort-header";

const PAGE_SIZE = 100;
const num = (n: number) => Math.round(n).toLocaleString("en-US");

/** Sell-through bands used by the filter chips and the tiles. */
const BANDS: { key: Band; label: string; hint: string }[] = [
  { key: "all", label: "All", hint: "" },
  { key: "high", label: "High (70%+)", hint: "selling through well: watch stock" },
  { key: "medium", label: "Medium (30–70%)", hint: "" },
  { key: "low", label: "Low (under 30%)", hint: "slow: too much stock for what sells" },
];
/** Item table columns: the number columns, plus Vendor (sorted A→Z). */
type RowSortKey = ItemSortKey | "vendor";
/** Vendor summary columns. */
type VendorSortKey = "vendor" | "items" | "sold" | "stock" | "sellThrough" | "high" | "medium" | "low" | "otbCost" | "markdown";
/** A vendor's sell-through plus its open-to-buy at cost and units to mark down. */
type VendorRow = VendorSellThrough & { otbCost: number; markdownQty: number };
const VENDOR_SORT_VALUE: Record<Exclude<VendorSortKey, "vendor">, (v: VendorRow) => number | null> = {
  otbCost: (v) => v.otbCost,
  markdown: (v) => v.markdownQty,
  items: (v) => v.items,
  sold: (v) => v.sold,
  stock: (v) => v.stock,
  sellThrough: (v) => v.sellThrough,
  high: (v) => v.high,
  medium: (v) => v.medium,
  low: (v) => v.low,
};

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
  const [sort, setSort] = useState<{ key: RowSortKey; dir: SortDir } | null>({ key: "sellThrough", dir: "desc" });
  // "items" = one row per item; "vendors" = vendor-wise summary.
  const [view, setView] = useState<"items" | "vendors">("items");
  const [vendorSort, setVendorSort] = useState<{ key: VendorSortKey; dir: SortDir }>({ key: "sellThrough", dir: "desc" });
  const [openKey, setOpenKey] = useState<string | null>(null);
  const closeItem = useCallback(() => setOpenKey(null), []);

  const dataDate = data.status === "ready" ? resolveDataDate(settings, data.meta.uploadDate) : null;

  // Every item that has something to sell (stock or sales in 2026), with its plan.
  const all = useMemo(() => {
    if (data.status !== "ready" || !dataDate) return [];
    const { vendors } = summariseVendors(data.items, settings, dataDate, openOrdersFor(data.items, orders).onOrder, data.brandMonths);
    return vendors.flatMap((v) => rankItems(v.items, settings.orderCoverWeeks)).filter((r) => sellThrough(r.item) !== null);
  }, [data, settings, dataDate, orders]);

  const vendors = useMemo(() => [...new Set(all.map((r) => r.item.vendor))].sort(), [all]);
  const inVendor = useMemo(() => all.filter((r) => vendor === "All" || r.item.vendor === vendor), [all, vendor]);

  // Overall sell-through = total sold ÷ (total sold + total stock), for the vendor chosen.
  const totals = useMemo(() => {
    const t = totalSellThrough(inVendor.map((r) => r.item));
    const count = (b: Band) => inVendor.filter((r) => inBand(sellThrough(r.item), b)).length;
    return { sold: t.sold, stock: t.stock, overall: t.sellThrough, high: count("high"), medium: count("medium"), low: count("low") };
  }, [inVendor]);

  // Vendor-wise summary, sorted by the chosen column (search filters vendor names).
  const vendorRows = useMemo(() => {
    const otb = new Map<string, { otbCost: number; markdownQty: number }>();
    for (const r of all) {
      const o = otb.get(r.item.vendor) ?? { otbCost: 0, markdownQty: 0 };
      if (r.otb.qty > 0) o.otbCost += r.otb.cost; // only items that still need buying
      o.markdownQty += r.otb.markdownQty;
      otb.set(r.item.vendor, o);
    }
    const rows: VendorRow[] = vendorSellThrough(all.map((r) => r.item)).map((v) => ({
      ...v,
      ...(otb.get(v.vendor) ?? { otbCost: 0, markdownQty: 0 }),
    }));
    const shown = rows.filter(
      (v) => view !== "vendors" || !search.trim() || v.vendor.toLowerCase().includes(search.trim().toLowerCase()),
    );
    return vendorSort.key === "vendor"
      ? sortByText(shown, (v) => v.vendor, vendorSort.dir)
      : sortByNumber(shown, VENDOR_SORT_VALUE[vendorSort.key], vendorSort.dir);
  }, [all, vendorSort, view, search]);

  const q = search.trim().toLowerCase();
  const rows = useMemo(() => {
    const found = inVendor.filter(
      (r) =>
        inBand(sellThrough(r.item), band) &&
        (!q || r.item.name.toLowerCase().includes(q) || r.item.code.toLowerCase().includes(q)),
    );
    if (!sort) return found;
    return sort.key === "vendor"
      ? sortByText(found, (r) => r.item.vendor, sort.dir)
      : sortByNumber(found, ITEM_SORT_VALUE[sort.key], sort.dir);
  }, [inVendor, band, q, sort]);

  const open: RankedItem | null = openKey === null ? null : (all.find((r) => r.key === openKey) ?? null);
  const onSort = (key: RowSortKey) => {
    setSort((s) => nextSort(s, key, key === "vendor" ? "asc" : "desc"));
    setLimit(PAGE_SIZE);
  };
  const onVendorSort = (key: VendorSortKey) => setVendorSort((s) => nextSort(s, key, key === "vendor" ? "asc" : "desc"));
  /** Open one vendor's items (from the vendor summary). */
  const showVendor = (name: string) => {
    setVendor(name);
    setView("items");
    setSearch("");
    setLimit(PAGE_SIZE);
  };
  const pickBand = (b: Band) => {
    setBand((cur) => (cur === b ? "all" : b));
    setView("items"); // bands filter items, so show the item list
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
              <div className="mr-2 inline-flex rounded-md border border-zinc-300 p-0.5" role="group" aria-label="View">
                {(["items", "vendors"] as const).map((v) => (
                  <button
                    key={v}
                    onClick={() => {
                      setView(v);
                      setSearch("");
                    }}
                    aria-pressed={view === v}
                    className={`rounded px-3 py-1 text-sm ${view === v ? "bg-violet-700 text-white" : "text-zinc-600 hover:bg-zinc-50"}`}
                  >
                    {v === "items" ? "Items" : "By vendor"}
                  </button>
                ))}
              </div>
              {view === "items" && BANDS.map((b) => (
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
                placeholder={view === "items" ? "Search item or code" : "Search vendor"}
                aria-label={view === "items" ? "Search items" : "Search vendors"}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setLimit(PAGE_SIZE);
                }}
                className="w-56 rounded-md border border-zinc-300 px-3 py-1.5 text-sm"
              />
              <span className="text-sm text-zinc-500">
                {view === "items" ? `${num(rows.length)} items` : `${num(vendorRows.length)} vendors`}
              </span>
            </div>

            {view === "vendors" && (
              <VendorSummary rows={vendorRows} sort={vendorSort} onSort={onVendorSort} selected={vendor} onPick={showVendor} />
            )}

            {view === "items" && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Item</th>
                    <SortHeader label="Vendor" sortKey="vendor" sort={sort} onSort={onSort} align="left" text />
                    <SortHeader label="Sold 2026" sortKey="sold" sort={sort} onSort={onSort} />
                    <SortHeader label="Stock" sortKey="stock" sort={sort} onSort={onSort} />
                    <SortHeader label="Sell-through" sortKey="sellThrough" sort={sort} onSort={onSort} align="left" />
                    <SortHeader label="Units / week" sortKey="weekly" sort={sort} onSort={onSort} />
                    <OtbHeaders sort={sort} onSort={onSort} />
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
                        <OtbCells r={r} otbWeeks={settings.otbWeeks} markdownPct={settings.markdownPct} />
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
            )}
            {view === "items" && rows.length > limit && (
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
      className={`group rounded-lg border bg-white p-4 text-left transition hover:border-violet-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-violet-600 ${props.active ? "border-violet-600 ring-2 ring-violet-200" : "border-zinc-200"}`}
    >
      <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-zinc-500">
        {props.label}
        <span className={`normal-case tracking-normal text-violet-700 transition ${props.active ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
          {props.active ? "Showing ✓" : "View list →"}
        </span>
      </div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${props.tone ?? "text-zinc-900"}`}>{props.value}</div>
      <div className="mt-1 text-xs text-zinc-500">{props.sub}</div>
    </button>
  );
}

/** Vendor-wise sell-through: one row per vendor; click a vendor to see its items. */
function VendorSummary({
  rows,
  sort,
  onSort,
  selected,
  onPick,
}: {
  rows: VendorRow[];
  sort: { key: VendorSortKey; dir: SortDir };
  onSort: (key: VendorSortKey) => void;
  selected: string;
  onPick: (vendor: string) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
          <tr>
            <SortHeader label="Vendor" sortKey="vendor" sort={sort} onSort={onSort} align="left" text />
            <SortHeader label="Items" sortKey="items" sort={sort} onSort={onSort} />
            <SortHeader label="Sold 2026" sortKey="sold" sort={sort} onSort={onSort} />
            <SortHeader label="Stock" sortKey="stock" sort={sort} onSort={onSort} />
            <SortHeader label="Sell-through" sortKey="sellThrough" sort={sort} onSort={onSort} align="left" />
            <SortHeader label="High" sortKey="high" sort={sort} onSort={onSort} />
            <SortHeader label="Medium" sortKey="medium" sort={sort} onSort={onSort} />
            <SortHeader label="Low" sortKey="low" sort={sort} onSort={onSort} />
            <SortHeader label="OTB at cost" sortKey="otbCost" sort={sort} onSort={onSort} />
            <SortHeader label="Markdown qty" sortKey="markdown" sort={sort} onSort={onSort} />
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {rows.map((v) => (
            <tr
              key={v.vendor}
              onClick={() => onPick(v.vendor)}
              title={`Show ${v.vendor}'s items`}
              className={`cursor-pointer hover:bg-violet-50 ${selected === v.vendor ? "bg-violet-50" : ""}`}
            >
              <td className="max-w-80 truncate px-3 py-2 font-medium text-zinc-900">{v.vendor}</td>
              <td className="px-3 py-2 text-right tabular-nums">{num(v.items)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{num(v.sold)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{num(v.stock)}</td>
              <td className="px-3 py-2">
                <div className="flex items-center gap-2">
                  <div className="h-2 w-28 shrink-0 rounded-full bg-zinc-100">
                    <div
                      className={`h-2 rounded-full ${v.sellThrough === null ? "" : v.sellThrough >= 0.7 ? "bg-emerald-500" : v.sellThrough >= 0.3 ? "bg-amber-400" : "bg-red-400"}`}
                      style={{ width: `${(v.sellThrough ?? 0) * 100}%` }}
                    />
                  </div>
                  <span className="w-10 text-right font-semibold tabular-nums">{percent(v.sellThrough)}</span>
                </div>
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{num(v.high)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-amber-700">{num(v.medium)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-red-700">{num(v.low)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-violet-700">
                {v.otbCost.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 })}
              </td>
              <td className={`px-3 py-2 text-right tabular-nums ${v.markdownQty ? "text-sky-700" : "text-zinc-300"}`}>
                {v.markdownQty ? num(v.markdownQty) : "–"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="p-8 text-center text-sm text-zinc-500">No vendors match.</p>}
    </div>
  );
}
