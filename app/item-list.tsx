"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RankedItem } from "@/lib/vendors";
import { sellThrough } from "@/lib/cover";
import { nextSort, sortByNumber } from "@/lib/sort";
import ItemPanel, { ActionBadge, OnOrderBadge } from "./item-panel";
import { ITEM_SORT_VALUE, percent, SortHeader, type ItemSort, type ItemSortKey } from "./sort-header";

const PAGE_SIZE = 100;
const num = (n: number) => Math.round(n).toLocaleString("en-US");
const compact = (n: number) => n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** The figure each list shows in its last number column, and its total. */
const METRIC: Record<ListMetric, { label: string; total: string; sortKey: ItemSortKey; value: (r: RankedItem) => number }> = {
  risk: { label: "Sales at risk", total: "sales at risk", sortKey: "risk", value: (r) => r.plan.salesAtRisk },
  value: { label: "Order value", total: "order value at cost", sortKey: "value", value: (r) => r.plan.suggestedValue },
  otb: { label: "OTB at cost", total: "open to buy at cost", sortKey: "otbCost", value: (r) => Math.max(0, r.otb.cost) },
  markdown: { label: "Markdown qty", total: "units to mark down", sortKey: "markdown", value: (r) => r.otb.markdownQty },
};

/** Which figure the list shows in its last number column. */
export type ListMetric = "risk" | "value" | "otb" | "markdown";

/**
 * List of items behind one of the dashboard numbers (e.g. the 66 items out of
 * stock), across all vendors. Click an item to open its panel, or a vendor to
 * go to its page.
 */
export default function ItemList({
  title,
  explain,
  rows,
  metric,
  dataDate,
  onClose,
  onVendor,
}: {
  title: string;
  explain: string;
  rows: RankedItem[];
  metric: ListMetric;
  dataDate: string;
  onClose: () => void;
  onVendor: (vendor: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [openKey, setOpenKey] = useState<string | null>(null);
  // Column sort chosen by clicking a header (null = the list's own order).
  const [sort, setSort] = useState<ItemSort>(null);
  const onSort = (key: ItemSortKey) => {
    setSort((s) => nextSort(s, key));
    setLimit(PAGE_SIZE);
  };
  const closeItem = useCallback(() => setOpenKey(null), []);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Esc closes the list (when no item panel is open on top of it).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && openKey === null && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, openKey]);
  useEffect(() => {
    closeRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const q = search.trim().toLowerCase();
  const shown = useMemo(() => {
    const found = rows.filter(
      (r) =>
        !q ||
        r.item.name.toLowerCase().includes(q) ||
        r.item.code.toLowerCase().includes(q) ||
        r.item.vendor.toLowerCase().includes(q),
    );
    return sort ? sortByNumber(found, ITEM_SORT_VALUE[sort.key], sort.dir) : found;
  }, [rows, q, sort]);
  const total = shown.reduce((t, r) => t + METRIC[metric].value(r), 0);
  const open = openKey === null ? null : (rows.find((r) => r.key === openKey) ?? null);

  return (
    <>
      <div className="fixed inset-0 z-[15] bg-zinc-900/30" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="fixed inset-x-0 top-8 z-[16] mx-auto flex max-h-[calc(100vh-4rem)] w-[min(1100px,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200 p-5">
          <div>
            <h2 className="text-lg font-semibold text-zinc-900">
              {title} <span className="text-zinc-400">· {num(rows.length)}</span>
            </h2>
            <p className="text-sm text-zinc-500">{explain}</p>
          </div>
          <button ref={closeRef} onClick={onClose} aria-label="Close" title="Close (Esc)" className="rounded-md px-2 py-1 text-zinc-500 hover:bg-zinc-100">
            ✕
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 px-5 py-3">
          <input
            placeholder="Search item, code or vendor"
            aria-label="Search the list"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setLimit(PAGE_SIZE);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape" && search) {
                e.stopPropagation();
                setSearch("");
              }
            }}
            className="min-w-64 flex-1 rounded-md border border-zinc-300 px-3 py-1.5 text-sm"
          />
          {sort && (
            <button onClick={() => setSort(null)} className="text-sm text-violet-700 hover:underline">
              Back to the list&apos;s order
            </button>
          )}
          <span className="text-sm text-zinc-600">
            {num(shown.length)} items · {METRIC[metric].total}{" "}
            <span className="font-semibold text-zinc-900">{compact(total)}</span>
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-zinc-50 text-left text-xs text-zinc-500">
              <tr>
                <th className="w-6 px-3 py-2" aria-label="Fast seller" />
                <th className="px-3 py-2 font-medium">Item</th>
                <th className="px-3 py-2 font-medium">Vendor</th>
                <SortHeader label="Units / week" sortKey="weekly" sort={sort} onSort={onSort} />
                <SortHeader label="Stock" sortKey="stock" sort={sort} onSort={onSort} />
                <SortHeader label="Cover (wks)" sortKey="cover" sort={sort} onSort={onSort} />
                <SortHeader label="Sell-through" sortKey="sellThrough" sort={sort} onSort={onSort} />
                <SortHeader
                  label={METRIC[metric].label}
                  sortKey={METRIC[metric].sortKey}
                  sort={sort}
                  onSort={onSort}
                />
                <th className="px-3 py-2 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {shown.slice(0, limit).map((r) => (
                <tr
                  key={r.key}
                  onClick={() => setOpenKey(r.key)}
                  className={`cursor-pointer hover:bg-violet-50 ${open?.key === r.key ? "bg-violet-50" : ""}`}
                >
                  <td className="px-3 py-2 text-center text-amber-500">{r.fastSeller ? "★" : ""}</td>
                  <td className="max-w-80 px-3 py-2">
                    <div className="truncate text-zinc-900" title={r.item.name}>{r.item.name}</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-zinc-400">{r.item.code}</span>
                      {r.onOrder && <OnOrderBadge qty={r.onOrder.qty} eta={r.onOrder.eta} />}
                    </div>
                  </td>
                  <td className="max-w-48 px-3 py-2">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onVendor(r.item.vendor);
                      }}
                      className="block truncate text-left text-violet-700 hover:underline"
                      title={`Open ${r.item.vendor}`}
                    >
                      {r.item.vendor}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.plan.weeklyDemand ? r.plan.weeklyDemand.toFixed(1) : "–"}</td>
                  <td className={`px-3 py-2 text-right tabular-nums ${r.item.stockQty <= 0 ? "font-semibold text-red-700" : ""}`}>
                    {num(r.item.stockQty)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {r.plan.weeksLeft === null ? "–" : r.plan.weeksLeft > 999 ? "999+" : r.plan.weeksLeft.toFixed(1)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{percent(sellThrough(r.item))}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">
                    {metric === "markdown" ? num(METRIC[metric].value(r)) : compact(METRIC[metric].value(r))}
                  </td>
                  <td className="px-3 py-2">
                    <ActionBadge r={r} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <p className="p-8 text-center text-sm text-zinc-500">No items match.</p>}
        </div>
        {shown.length > limit && (
          <button onClick={() => setLimit((l) => l + PAGE_SIZE)} className="border-t border-zinc-200 py-2 text-sm text-violet-700 hover:bg-zinc-50">
            Show more ({num(shown.length - limit)} left)
          </button>
        )}
      </div>

      {open && <ItemPanel r={open} dataDate={dataDate} onClose={closeItem} />}
    </>
  );
}
