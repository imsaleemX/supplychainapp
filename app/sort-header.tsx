"use client";

import { sellThrough } from "@/lib/cover";
import type { SortDir } from "@/lib/sort";
import type { RankedItem } from "@/lib/vendors";

/** Number columns the item tables can be sorted by (owner's request: high to low). */
export type ItemSortKey = "weekly" | "stock" | "cover" | "sellThrough" | "risk" | "value" | "sold" | "otbQty" | "otbCost" | "markdown";

export const ITEM_SORT_VALUE: Record<ItemSortKey, (r: RankedItem) => number | null> = {
  weekly: (r) => (r.plan.weeklyDemand > 0 ? r.plan.weeklyDemand : null),
  stock: (r) => r.item.stockQty,
  cover: (r) => r.plan.weeksLeft,
  sellThrough: (r) => sellThrough(r.item),
  risk: (r) => r.plan.salesAtRisk,
  value: (r) => r.plan.suggestedValue,
  sold: (r) => r.item.qty26,
  otbQty: (r) => r.otb.qty,
  otbCost: (r) => r.otb.cost,
  markdown: (r) => r.otb.markdownQty,
};

export type ItemSort = { key: ItemSortKey; dir: SortDir } | null;

/**
 * A clickable column header. Number columns: first click high to low (▼), the
 * next low to high (▲); items without a value always go last. Text columns
 * (text=true): first click A→Z, the next Z→A.
 */
export function SortHeader<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  align = "right",
  text = false,
}: {
  label: string;
  sortKey: K;
  sort: { key: K; dir: SortDir } | null;
  onSort: (key: K) => void;
  align?: "left" | "right";
  text?: boolean;
}) {
  const active = sort?.key === sortKey;
  const dir = active ? sort!.dir : text ? "asc" : "desc";
  const describe = (d: SortDir) => (text ? (d === "asc" ? "A to Z" : "Z to A") : d === "desc" ? "High to low" : "Low to high");
  return (
    <th
      className={`px-3 py-2 font-medium ${align === "right" ? "text-right" : "text-left"}`}
      aria-sort={active ? (dir === "desc" ? "descending" : "ascending") : "none"}
    >
      <button
        onClick={(e) => {
          e.stopPropagation();
          onSort(sortKey);
        }}
        className={`inline-flex items-center gap-1 whitespace-nowrap hover:text-violet-700 ${active ? "text-violet-700" : ""}`}
        title={active ? `${describe(dir)}: click for ${describe(dir === "desc" ? "asc" : "desc").toLowerCase()}` : `Sort ${describe(dir).toLowerCase()}`}
      >
        {label}
        <span aria-hidden="true" className={active ? "" : "text-zinc-300"}>
          {text ? (dir === "asc" ? "A→Z" : "Z→A") : dir === "desc" ? "▼" : "▲"}
        </span>
      </button>
    </th>
  );
}

/** "82%" for a sell-through between 0 and 1, "–" when there is nothing to sell. */
export const percent = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
