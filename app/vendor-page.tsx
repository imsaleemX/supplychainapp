"use client";

import { useCallback, useMemo, useState } from "react";
import {
  LIST_VIEWS,
  listFor,
  needsAction,
  rankItems,
  type ListView,
  type Group,
  type RankedItem,
  type VendorSummary,
} from "@/lib/vendors";
import { prefillLines } from "@/lib/orders";
import { setDraft, todayIso, useDrafts, useSettings } from "@/lib/store";
import { sellThrough } from "@/lib/cover";
import { nextSort, sortByNumber } from "@/lib/sort";
import ItemPanel, { ActionBadge, OnOrderBadge } from "./item-panel";
import { OtbCells, OtbHeaders } from "./otb-cells";
import { ITEM_SORT_VALUE, percent, SortHeader, type ItemSort, type ItemSortKey } from "./sort-header";
import OrderDraft from "./order-draft";

const PAGE_SIZE = 50;

type Filter = "all" | "action" | "fast";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "action", label: "Needs action" },
  { key: "fast", label: "Fast sellers only" },
];

const compact = (n: number) =>
  n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });

const GROUP_ROW: Record<Group, string> = {
  "order-now": "",
  "order-by": "",
  ok: "",
  liquidate: "text-zinc-500",
  "no-demand": "text-zinc-400",
};

export default function VendorPage({
  v,
  okAfterWeeks,
  dataDate,
}: {
  v: VendorSummary;
  /** Last order date further away than this = "ok" (the order cover setting). */
  okAfterWeeks: number;
  dataDate: string;
}) {
  // A chip filter, or one of the header numbers that was clicked (e.g. "Out of stock").
  const [filter, setFilter] = useState<Filter | ListView>("all");
  const draftCount = Object.keys(useDrafts()[v.name] ?? {}).length;
  const settings = useSettings();
  // Date the draft order screen was opened (YYYY-MM-DD); null = closed.
  const [orderToday, setOrderToday] = useState<string | null>(null);
  const closeOrder = useCallback(() => setOrderToday(null), []);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const showFact = (view: ListView) => {
    setFilter((f) => (f === view ? "all" : view));
    setLimit(PAGE_SIZE);
  };
  // Remember which item is open by its unique row key, and look it up in the
  // latest numbers, so the panel stays correct when settings or the data change.
  const [openKey, setOpenKey] = useState<string | null>(null);
  const close = useCallback(() => setOpenKey(null), []);

  const ranked = useMemo(() => rankItems(v.items, okAfterWeeks), [v.items, okAfterWeeks]);
  const open = openKey === null ? null : (ranked.find((r) => r.key === openKey) ?? null);
  const orderSoon = ranked.filter((r) => r.group === "order-by").length;
  const maxWeekly = useMemo(() => Math.max(0, ...ranked.map((r) => r.plan.weeklyDemand)), [ranked]);
  const counts = {
    all: ranked.length,
    action: ranked.filter((r) => needsAction(r.group)).length,
    fast: ranked.filter((r) => r.fastSeller).length,
  };
  // Column sort chosen by clicking a header (null = most urgent first).
  const [sort, setSort] = useState<ItemSort>(null);
  const onSort = (key: ItemSortKey) => {
    setSort((s) => nextSort(s, key));
    setLimit(PAGE_SIZE);
  };

  const factFilter = filter in LIST_VIEWS ? (filter as ListView) : null;
  const filtered = factFilter
    ? listFor(factFilter, ranked)
    : ranked.filter((r) => (filter === "action" ? needsAction(r.group) : filter === "fast" ? r.fastSeller : true));
  const rows = sort ? sortByNumber(filtered, ITEM_SORT_VALUE[sort.key], sort.dir) : filtered;

  return (
    <section id="vendor-panel" className="min-w-0 rounded-lg border border-zinc-200 bg-white">
      {/* Header */}
      <div className="border-b border-zinc-200 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-zinc-900" title={v.name}>{v.name}</h2>
            <p className="mt-0.5 text-sm text-zinc-500">
              {v.country ?? "Country not set"} · lead time {v.leadTimeWeeks} wks · {v.items.length} items
            </p>
          </div>
          <button
            onClick={() => {
              // A new draft starts with the ORDER NOW items and orders due within 4 weeks.
              if (draftCount === 0) setDraft(v.name, prefillLines(ranked));
              setOrderToday(todayIso());
            }}
            className="rounded-md bg-violet-700 px-4 py-2 text-sm font-medium text-white hover:bg-violet-800"
          >
            Generate order{draftCount ? ` (${draftCount} in draft)` : ""}
          </button>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Fact label="Order now" value={String(v.urgent)} tone={v.urgent ? "text-red-700" : undefined} active={filter === "order-now"} onClick={() => showFact("order-now")} />
          <Fact label={`Order in next ${okAfterWeeks} wks`} value={String(orderSoon)} tone={orderSoon ? "text-amber-700" : undefined} active={filter === "order-soon"} onClick={() => showFact("order-soon")} />
          <Fact label="Out of stock" value={String(v.outOfStock)} tone={v.outOfStock ? "text-red-700" : undefined} active={filter === "out-of-stock"} onClick={() => showFact("out-of-stock")} />
          <Fact label="Sales at risk" value={compact(v.salesAtRisk)} tone={v.salesAtRisk ? "text-red-700" : undefined} active={filter === "sales-at-risk"} onClick={() => showFact("sales-at-risk")} />
          <Fact label="Order value" value={compact(v.orderValue)} active={filter === "order-value"} onClick={() => showFact("order-value")} />
        </dl>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 px-5 py-3">
        <h3 className="mr-2 text-sm font-semibold text-zinc-900">Top selling items</h3>
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => {
              setFilter(f.key);
              setLimit(PAGE_SIZE);
            }}
            aria-pressed={filter === f.key}
            className={`rounded-full border px-3 py-1 text-sm ${
              filter === f.key ? "border-violet-700 bg-violet-700 text-white" : "border-zinc-300 text-zinc-600 hover:bg-zinc-50"
            }`}
          >
            {f.label} <span className="font-semibold">{counts[f.key]}</span>
          </button>
        ))}
        {factFilter && (
          <button
            onClick={() => setFilter("all")}
            className="rounded-full border border-violet-700 bg-violet-700 px-3 py-1 text-sm text-white"
            title="Show all items again"
          >
            {LIST_VIEWS[factFilter].title} <span className="font-semibold">{rows.length}</span> ✕
          </button>
        )}
        <span className="ml-auto text-xs text-zinc-500">
          {sort ? (
            <button onClick={() => setSort(null)} className="text-violet-700 hover:underline">
              Sorted by column · back to most urgent first
            </button>
          ) : factFilter ? (
            LIST_VIEWS[factFilter].explain
          ) : (
            "most urgent first · click a column to sort"
          )}
        </span>
      </div>

      {/* Items */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
            <tr>
              <th className="w-6 px-3 py-2" aria-label="Fast seller" />
              <th className="px-3 py-2 font-medium">Item</th>
              <SortHeader label="Units / week" sortKey="weekly" sort={sort} onSort={onSort} align="left" />
              <SortHeader label="Stock" sortKey="stock" sort={sort} onSort={onSort} />
              <SortHeader label="Cover (wks)" sortKey="cover" sort={sort} onSort={onSort} />
              <SortHeader label="Sell-through" sortKey="sellThrough" sort={sort} onSort={onSort} />
              <OtbHeaders sort={sort} onSort={onSort} />
              <th className="px-3 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {rows.slice(0, limit).map((r) => (
              <tr
                key={r.key}
                onClick={() => setOpenKey(r.key)}
                className={`cursor-pointer hover:bg-violet-50 ${GROUP_ROW[r.group]} ${open?.key === r.key ? "bg-violet-50" : ""}`}
              >
                <td className="px-3 py-2 text-center text-amber-500" title={r.fastSeller ? "Fast seller (top 20%)" : undefined}>
                  {r.fastSeller ? "★" : ""}
                </td>
                <td className="max-w-80 px-3 py-2">
                  <div className="truncate text-zinc-900" title={r.item.name}>{r.item.name}</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-zinc-400">{r.item.code}</span>
                    {r.onOrder && <OnOrderBadge qty={r.onOrder.qty} eta={r.onOrder.eta} />}
                  </div>
                </td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <div className="h-2 w-24 shrink-0 rounded-full bg-zinc-100">
                      <div
                        className="h-2 rounded-full bg-violet-500"
                        style={{ width: `${maxWeekly ? (r.plan.weeklyDemand / maxWeekly) * 100 : 0}%` }}
                      />
                    </div>
                    <span className="tabular-nums">{r.plan.weeklyDemand ? r.plan.weeklyDemand.toFixed(1) : "–"}</span>
                  </div>
                </td>
                <td className={`px-3 py-2 text-right tabular-nums ${r.item.stockQty <= 0 ? "font-semibold text-red-700" : ""}`}>
                  {Math.round(r.item.stockQty).toLocaleString("en-US")}
                </td>
                <td className={`px-3 py-2 text-right tabular-nums ${r.plan.weeksLeft === 0 ? "font-semibold text-red-700" : ""}`}>
                  {coverText(r)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums" title={`${Math.round(r.item.qty26)} sold in 2026 ÷ (${Math.round(r.item.qty26)} + ${Math.max(0, Math.round(r.item.stockQty))} in stock)`}>
                  {percent(sellThrough(r.item))}
                </td>
                <OtbCells r={r} otbWeeks={settings.otbWeeks} markdownPct={settings.markdownPct} />
                <td className="px-3 py-2">
                  <ActionBadge r={r} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-6 text-center text-sm text-zinc-500">No items in this filter.</p>}
      </div>
      {rows.length > limit && (
        <button
          onClick={() => setLimit((l) => l + PAGE_SIZE)}
          className="w-full border-t border-zinc-200 py-2 text-sm text-violet-700 hover:bg-zinc-50"
        >
          Show more ({rows.length - limit} left)
        </button>
      )}

      {open && <ItemPanel r={open} dataDate={dataDate} onClose={close} />}
      {orderToday && <OrderDraft v={v} ranked={ranked} today={orderToday} onClose={closeOrder} />}
    </section>
  );
}

function coverText(r: RankedItem) {
  const w = r.plan.weeksLeft;
  if (w === null) return "–";
  if (w === 0) return "0";
  if (w > 999) return "999+";
  return w < 10 ? w.toFixed(1) : Math.round(w).toString();
}

/** A header number; clicking it shows the items behind it in the list below (click again to undo). */
function Fact(props: { label: string; value: string; tone?: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={props.onClick}
      aria-pressed={props.active}
      title={props.active ? "Show all items again" : "Show these items"}
      className={`rounded-md px-2 py-1 text-left transition hover:bg-violet-50 ${props.active ? "bg-violet-50 ring-2 ring-violet-500" : ""}`}
    >
      <span className="block text-xs text-zinc-500">{props.label}</span>
      <span className={`block text-lg font-semibold tabular-nums ${props.tone ?? "text-zinc-900"}`}>{props.value}</span>
    </button>
  );
}
