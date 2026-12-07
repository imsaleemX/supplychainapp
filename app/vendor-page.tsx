"use client";

import { useMemo, useState } from "react";
import {
  needsAction,
  rankItems,
  SOON_WEEKS,
  type Group,
  type RankedItem,
  type VendorSummary,
} from "@/lib/vendors";

const PAGE_SIZE = 50;

type Filter = "all" | "action" | "fast";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "action", label: "Needs action" },
  { key: "fast", label: "Fast sellers only" },
];

const compact = (n: number) =>
  n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

const GROUP_ROW: Record<Group, string> = {
  "order-now": "",
  "order-by": "",
  ok: "",
  liquidate: "text-zinc-500",
  "no-demand": "text-zinc-400",
};

export default function VendorPage({ v }: { v: VendorSummary }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [open, setOpen] = useState<RankedItem | null>(null);

  const ranked = useMemo(() => rankItems(v.items), [v.items]);
  const maxWeekly = useMemo(() => Math.max(0, ...ranked.map((r) => r.plan.weeklyDemand)), [ranked]);
  const counts = {
    all: ranked.length,
    action: ranked.filter((r) => needsAction(r.group)).length,
    fast: ranked.filter((r) => r.fastSeller).length,
  };
  const rows = ranked.filter((r) =>
    filter === "action" ? needsAction(r.group) : filter === "fast" ? r.fastSeller : true,
  );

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
            disabled
            title="Generating orders comes in issue #7"
            className="rounded-md bg-violet-700 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            Generate order
          </button>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Fact label="Order now" value={String(v.urgent)} tone={v.urgent ? "text-red-700" : undefined} />
          <Fact label={`Order within ${SOON_WEEKS} wks`} value={String(v.soon)} tone={v.soon ? "text-amber-700" : undefined} />
          <Fact label="Out of stock" value={String(v.outOfStock)} tone={v.outOfStock ? "text-red-700" : undefined} />
          <Fact label="Sales at risk" value={compact(v.salesAtRisk)} tone={v.salesAtRisk ? "text-red-700" : undefined} />
          <Fact label="Order value" value={compact(v.orderValue)} />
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
        <span className="ml-auto text-xs text-zinc-500">most urgent first</span>
      </div>

      {/* Items */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
            <tr>
              <th className="w-6 px-3 py-2" aria-label="Fast seller" />
              <th className="px-3 py-2 font-medium">Item</th>
              <th className="px-3 py-2 font-medium">Units / week</th>
              <th className="px-3 py-2 text-right font-medium">Cover (wks)</th>
              <th className="px-3 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {rows.slice(0, limit).map((r, i) => (
              <tr
                key={`${r.item.code}-${i}`}
                onClick={() => setOpen(r)}
                className={`cursor-pointer hover:bg-violet-50 ${GROUP_ROW[r.group]} ${open === r ? "bg-violet-50" : ""}`}
              >
                <td className="px-3 py-2 text-center text-amber-500" title={r.fastSeller ? "Fast seller (top 20%)" : undefined}>
                  {r.fastSeller ? "★" : ""}
                </td>
                <td className="max-w-80 px-3 py-2">
                  <div className="truncate text-zinc-900" title={r.item.name}>{r.item.name}</div>
                  <div className="font-mono text-xs text-zinc-400">{r.item.code}</div>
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
                <td className={`px-3 py-2 text-right tabular-nums ${r.plan.weeksLeft === 0 ? "font-semibold text-red-700" : ""}`}>
                  {coverText(r)}
                </td>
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

      {open && <ItemPanel r={open} onClose={() => setOpen(null)} />}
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

function ActionBadge({ r }: { r: RankedItem }) {
  const p = r.plan;
  switch (r.group) {
    case "order-now":
      return (
        <span className="whitespace-nowrap rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">
          ORDER NOW
          {p.weeksUntilOrder! < -0.5 && <span className="font-normal"> · {Math.round(-p.weeksUntilOrder!)} wks late</span>}
        </span>
      );
    case "order-by":
      return (
        <span className="whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
          Order by {shortDate(p.lastOrderDate!)}
        </span>
      );
    case "ok":
      return <span className="text-xs text-emerald-700">ok</span>;
    case "liquidate":
      return (
        <span className="whitespace-nowrap rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800">
          Liquidate
        </span>
      );
    default:
      return <span className="text-xs text-zinc-400">no sales</span>;
  }
}

/** Placeholder side panel: the sales chart and order suggestion come in issues #5 and #6. */
function ItemPanel({ r, onClose }: { r: RankedItem; onClose: () => void }) {
  return (
    <aside
      role="dialog"
      aria-label={r.item.name}
      className="fixed inset-y-0 right-0 z-20 w-full max-w-md overflow-y-auto border-l border-zinc-200 bg-white p-6 shadow-xl"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-zinc-900">{r.item.name}</h2>
          <p className="font-mono text-xs text-zinc-400">{r.item.code}</p>
        </div>
        <button onClick={onClose} aria-label="Close" className="rounded-md px-2 py-1 text-zinc-500 hover:bg-zinc-100">
          ✕
        </button>
      </div>
      <div className="mt-4">
        <ActionBadge r={r} />
      </div>
      <p className="mt-6 rounded-md bg-zinc-50 px-4 py-3 text-sm text-zinc-500">
        The yearly sales chart (issue #5) and the order suggestion with its reason (issue #6) will appear here.
      </p>
    </aside>
  );
}

function Fact(props: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <dt className="text-xs text-zinc-500">{props.label}</dt>
      <dd className={`text-lg font-semibold tabular-nums ${props.tone ?? "text-zinc-900"}`}>{props.value}</dd>
    </div>
  );
}
