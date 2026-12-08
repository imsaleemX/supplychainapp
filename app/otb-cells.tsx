"use client";

import type { SortDir } from "@/lib/sort";
import type { RankedItem } from "@/lib/vendors";
import { SortHeader, type ItemSortKey } from "./sort-header";

const num = (n: number) => Math.round(n).toLocaleString("en-US");
const signed = (n: number) => (n < 0 ? `−${num(-n)}` : num(n));
const compactSigned = (n: number) => {
  const text = Math.abs(n).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
  return n < 0 ? `−${text}` : text;
};

/** Sortable headers for the three open-to-buy columns. */
export function OtbHeaders<K extends string>({
  sort,
  onSort,
}: {
  sort: { key: K | ItemSortKey; dir: SortDir } | null;
  onSort: (key: ItemSortKey) => void;
}) {
  const s = sort && (["otbQty", "otbCost", "markdown"] as string[]).includes(sort.key) ? (sort as { key: ItemSortKey; dir: SortDir }) : null;
  return (
    <>
      <SortHeader label="OTB qty" sortKey="otbQty" sort={s} onSort={onSort} />
      <SortHeader label="OTB at cost" sortKey="otbCost" sort={s} onSort={onSort} />
      <SortHeader label="Markdown qty" sortKey="markdown" sort={s} onSort={onSort} />
    </>
  );
}

/**
 * The three open-to-buy cells: OTB qty and OTB at cost (negative = over-bought,
 * shown in grey) and the units to mark down.
 */
export function OtbCells({ r, otbWeeks, markdownPct }: { r: RankedItem; otbWeeks: number; markdownPct: number }) {
  const o = r.otb;
  const why =
    `OTB = ${num(o.plannedSales)} planned sales (${otbWeeks} wks) + ${num(o.closingStock)} closing stock − ` +
    `${num(r.plan.stockQty)} stock − ${num(r.plan.onOrderQty)} on order = ${signed(o.qty)}`;
  return (
    <>
      <td className={`px-3 py-2 text-right tabular-nums ${o.qty > 0 ? "font-semibold text-violet-700" : "text-zinc-400"}`} title={why}>
        {signed(o.qty)}
      </td>
      <td className={`px-3 py-2 text-right tabular-nums ${o.qty > 0 ? "text-zinc-900" : "text-zinc-400"}`} title={why}>
        {compactSigned(o.cost)}
      </td>
      <td
        className={`px-3 py-2 text-right tabular-nums ${o.markdownQty > 0 ? "font-semibold text-sky-700" : "text-zinc-300"}`}
        title={o.markdownQty > 0 ? `${num(o.markdownQty)} excess units to mark down ${markdownPct}%` : "No excess stock"}
      >
        {o.markdownQty > 0 ? num(o.markdownQty) : "–"}
      </td>
    </>
  );
}
