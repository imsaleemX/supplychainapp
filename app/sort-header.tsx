"use client";

import { sellThrough } from "@/lib/cover";
import type { SortDir } from "@/lib/sort";
import type { RankedItem } from "@/lib/vendors";

/** Number columns the item tables can be sorted by (owner's request: high to low). */
export type ItemSortKey = "weekly" | "stock" | "cover" | "sellThrough" | "risk" | "value" | "sold";

export const ITEM_SORT_VALUE: Record<ItemSortKey, (r: RankedItem) => number | null> = {
  weekly: (r) => (r.plan.weeklyDemand > 0 ? r.plan.weeklyDemand : null),
  stock: (r) => r.item.stockQty,
  cover: (r) => r.plan.weeksLeft,
  sellThrough: (r) => sellThrough(r.item),
  risk: (r) => r.plan.salesAtRisk,
  value: (r) => r.plan.suggestedValue,
  sold: (r) => r.item.qty26,
};

export type ItemSort = { key: ItemSortKey; dir: SortDir } | null;

/**
 * A clickable column header. First click sorts high to low (▼), the next low
 * to high (▲). Items without a value always go last.
 */
export function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
  align = "right",
}: {
  label: string;
  sortKey: ItemSortKey;
  sort: ItemSort;
  onSort: (key: ItemSortKey) => void;
  align?: "left" | "right";
}) {
  const active = sort?.key === sortKey;
  return (
    <th
      className={`px-3 py-2 font-medium ${align === "right" ? "text-right" : "text-left"}`}
      aria-sort={active ? (sort!.dir === "desc" ? "descending" : "ascending") : "none"}
    >
      <button
        onClick={(e) => {
          e.stopPropagation();
          onSort(sortKey);
        }}
        className={`inline-flex items-center gap-1 whitespace-nowrap hover:text-violet-700 ${active ? "text-violet-700" : ""}`}
        title={active ? (sort!.dir === "desc" ? "High to low: click for low to high" : "Low to high: click for high to low") : "Sort high to low"}
      >
        {label}
        <span aria-hidden="true" className={active ? "" : "text-zinc-300"}>
          {active ? (sort!.dir === "desc" ? "▼" : "▲") : "▼"}
        </span>
      </button>
    </th>
  );
}

/** "82%" for a sell-through between 0 and 1, "–" when there is nothing to sell. */
export const percent = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
