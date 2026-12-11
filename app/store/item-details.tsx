"use client";

// Item details for a store (issue #39): yearly sales for all stores and for
// this store, averages, what can sell, stock split and the store's request.
// Quantities only: no prices, costs or values.

import { useEffect, useRef, useState } from "react";
import { Fact, SalesChart, shortDate } from "@/app/item-panel";
import { LOW_COVER_WEEKS, type ColumnFilters, type DemandLine } from "@/lib/store-demand";
import { useRequestEditor } from "./request-editor";

/** Chart bar → the table rows of that year (2026 has "so far" and "full year"). */
const BAR_ROWS = [[0], [1], [2], [3, 4], [5]];
const num = (n: number) => Math.round(n).toLocaleString();
const coverText = (n: number | null) => (n === null ? "– (no sales)" : `${n > 999 ? "999+" : n < 10 ? n.toFixed(1) : num(n)} wks`);
const avg = (n: number) => (n > 0 && n < 10 ? n.toFixed(1) : num(n));

export default function ItemDetails({
  line: l,
  store,
  storeName,
  request,
  dataDate,
  windowWeeks,
  onClose,
  onFilter,
}: {
  line: DemandLine;
  store: string;
  storeName: string;
  request?: { qty: number; note: string };
  dataDate: Date;
  windowWeeks: number;
  onClose: () => void;
  /** Close the panel and filter the table (by vendor, brand or stock). */
  onFilter: (f: Partial<ColumnFilters> & { brand?: string }) => void;
}) {
  // The chart bar being hovered or tapped: its year's rows are highlighted.
  const [bar, setBar] = useState<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  // Esc closes the panel, after saving what is being typed: a box saves when
  // it is left, so leave it first. Tab stays inside the panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        (document.activeElement as HTMLElement | null)?.blur();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const focusable = [...panelRef.current.querySelectorAll<HTMLElement>("button, input:not([disabled]), select, textarea, [tabindex]:not([tabindex='-1'])")];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const inside = panelRef.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // While open: focus starts on the close button and the page behind does not
  // scroll. On closing, focus goes back to the item that was clicked.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const editor = useRequestEditor(store, l, request);
  const s = l.share;
  const [q23, q24, q25, q26] = l.allQty;
  const growth = Math.round(l.growth * 100);
  // Average of the full years that had sales (2023–2025).
  const pastYears = [q23, q24, q25].filter((q) => q > 0);
  const pastAvg = pastYears.length ? pastYears.reduce((a, b) => a + b, 0) / pastYears.length : 0;
  const rows: { label: string; all: number; hint?: string; strong?: boolean }[] = [
    { label: "2023", all: q23 },
    { label: "2024", all: q24 },
    { label: "2025", all: q25 },
    { label: `2026 so far (to ${shortDate(dataDate)})`, all: q26 },
    { label: "2026 full year (est.)", all: l.annual26 },
    { label: "2027 forecast", all: l.forecast27, strong: true },
  ];

  return (
    <>
      <div className="fixed inset-0 z-20 bg-zinc-900/20" onClick={onClose} aria-hidden="true" />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={l.name}
        className="fixed inset-y-0 right-0 z-30 w-full max-w-lg overflow-y-auto border-l border-zinc-200 bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-zinc-500">
              <button onClick={() => onFilter({ brand: l.brand })} className="hover:text-violet-700 hover:underline" title={`Show all ${l.brand} items`}>
                {l.brand}
              </button>{" "}
              ·{" "}
              <button onClick={() => onFilter({ vendors: [l.vendor] })} className="hover:text-violet-700 hover:underline" title={`Show all items from ${l.vendor}`}>
                {l.vendor}
              </button>
            </p>
            <h2 className="mt-0.5 text-lg font-semibold text-zinc-900">{l.name}</h2>
            <p className="font-mono text-xs text-zinc-400">{l.code}</p>
            {l.collection && <p className="mt-0.5 text-xs text-zinc-500">Collection {l.collection}</p>}
          </div>
          <button ref={closeRef} onClick={onClose} aria-label="Close" title="Close (Esc)" className="rounded-md px-2 py-1 text-zinc-500 hover:bg-zinc-100">
            ✕
          </button>
        </div>

        <section className="mt-6">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-zinc-900">Yearly sales, all stores (units)</h3>
            <span className={`text-xs ${growth > 0 ? "text-emerald-700" : growth < 0 ? "text-red-700" : "text-zinc-500"}`}>
              2027: {growth > 0 ? "+" : ""}
              {growth}% (growth set in Settings)
            </span>
          </div>
          <SalesChart
            onPick={setBar}
            years={[
              { year: "2023", value: q23 },
              { year: "2024", value: q24 },
              { year: "2025", value: q25 },
              { year: "2026", value: l.annual26, ytd: q26, note: "annualised" },
              { year: "2027", value: l.forecast27, note: "forecast", forecast: true },
            ]}
          />
        </section>

        <section className="mt-4">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-zinc-500">
              <tr>
                <th className="py-1 font-medium">Units sold</th>
                <th className="py-1 text-right font-medium">All stores</th>
                <th className="py-1 text-right font-medium" title={`Estimated: all stores × your ${(s * 100).toFixed(1)}% share of ${l.brand}`}>
                  Your store (est.)
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr
                  key={r.label}
                  className={`border-t border-zinc-100 ${r.strong ? "font-semibold text-emerald-800" : "text-zinc-700"} ${bar !== null && BAR_ROWS[bar]?.includes(i) ? "bg-amber-50" : ""}`}
                >
                  <td className="py-1.5">{r.label}</td>
                  <td className="py-1.5 text-right tabular-nums">{num(r.all)}</td>
                  <td className="py-1.5 text-right tabular-nums">{num(r.all * s)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-zinc-500">
            Your store&apos;s units are estimated: all stores × your share of {l.brand} in 2026 ({(s * 100).toFixed(1)}%). The file has no item-by-store
            sales yet.
          </p>
        </section>

        <section className="mt-6">
          <h3 className="text-sm font-semibold text-zinc-900">Average sales and what can sell</h3>
          <table className="mt-2 w-full text-sm">
            <thead className="text-left text-xs text-zinc-500">
              <tr>
                <th className="py-1 font-medium" />
                <th className="py-1 text-right font-medium">All stores</th>
                <th className="py-1 text-right font-medium">Your store (est.)</th>
              </tr>
            </thead>
            <tbody className="text-zinc-700">
              <Pair label="Per week, 2026" all={l.annual26 / 52} share={s} fmt={avg} />
              <Pair label="Per month, 2026" all={l.annual26 / 12} share={s} fmt={avg} />
              <Pair label={`Per year, 2023–25 average${pastYears.length === 0 ? " (no sales then)" : pastYears.length < 3 ? ` (${pastYears.length} ${pastYears.length === 1 ? "year" : "years"} with sales)` : ""}`} all={pastAvg} share={s} fmt={num} />
              <Pair label="Forecast per week" all={l.weekly} share={s} fmt={avg} />
              <tr className="border-t border-zinc-100 font-semibold text-zinc-900">
                <td className="py-1.5">Can sell in the next {windowWeeks} weeks</td>
                <td className="py-1.5 text-right tabular-nums">{num(l.weekly * windowWeeks)}</td>
                <td className="py-1.5 text-right tabular-nums text-violet-800">{num(l.suggested)}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-1 text-xs text-zinc-500">
            Forecast = 2026 pace × the growth set in Settings, shaped by Ramadan and Hajj for the weeks you order for. &quot;Can sell&quot; for your store
            is your suggested qty.
          </p>
        </section>

        <section className="mt-6">
          <h3 className="text-sm font-semibold text-zinc-900">Stock</h3>
          <dl className="mt-2 grid grid-cols-3 gap-4 text-sm">
            <Fact
              label="Warehouse (est.)"
              value={l.warehouseStock === null ? "–" : num(l.warehouseStock)}
              explain={<>Total stock {num(l.stock)} × the warehouses&apos; share of all stock in the store list. An estimate until stock per location is in the file.</>}
            />
            <Fact
              label="Stores (est.)"
              value={l.storesStock === null ? "–" : num(l.storesStock)}
              explain={<>Total stock {num(l.stock)} minus the warehouse estimate: the stock spread across all stores.</>}
            />
            <Fact label="Total" value={num(l.stock)} warn={l.stock <= 0} explain={<>All stock of this item in the file, in every location.</>} />
            <Fact
              label="Forward cover"
              value={coverText(l.forwardCover)}
              hint="stock ÷ 2026 weekly sales"
              warn={l.forwardCover !== null && l.forwardCover < LOW_COVER_WEEKS}
              explain={
                l.forwardCover === null ? (
                  <>Nothing sold in 2026, so there is no cover to work out.</>
                ) : (
                  <>
                    {num(l.stock)} in stock ÷ {avg(l.annual26 / 52)} sold a week in 2026 so far = {coverText(l.forwardCover)}.
                  </>
                )
              }
            />
          </dl>
          <p className="mt-1 text-xs text-zinc-500">
            The file has one stock total per item. It is split by the warehouses&apos; share of all stock in the store list, which is a share
            of stock value, not units, so it is a rough guide. Real figures need the item-by-location export.
          </p>
          <div className="mt-2 flex flex-wrap gap-2 text-xs">
            <button onClick={() => onFilter({ stock: "out" })} className="rounded-full border border-zinc-300 px-2.5 py-0.5 hover:border-violet-400 hover:text-violet-700">
              All items out of stock
            </button>
            <button onClick={() => onFilter({ stock: "low" })} className="rounded-full border border-zinc-300 px-2.5 py-0.5 hover:border-violet-400 hover:text-violet-700">
              All items under {LOW_COVER_WEEKS} weeks cover
            </button>
          </div>
        </section>

        <section className="mt-6 rounded-lg border border-violet-200 bg-violet-50/50 p-4">
          <h3 className="text-sm font-semibold text-zinc-900">Your request for {storeName}</h3>
          <p className="mt-1 text-sm text-zinc-600">
            Suggested: <span className="font-semibold text-zinc-900">{num(l.suggested)} units</span> for the next {windowWeeks} weeks
          </p>
          <div className="mt-3 flex items-start gap-3">
            <label className="text-xs text-zinc-500">
              My qty
              <span className="mt-1 block">{editor.qtyInput}</span>
              {editor.overText}
            </label>
            <label className="flex-1 text-xs text-zinc-500">
              Reason / note
              <span className="mt-1 block">{editor.noteInput}</span>
            </label>
          </div>
        </section>
      </aside>
    </>
  );
}

function Pair({ label, all, share, fmt }: { label: string; all: number; share: number; fmt: (n: number) => string }) {
  return (
    <tr className="border-t border-zinc-100">
      <td className="py-1.5">{label}</td>
      <td className="py-1.5 text-right tabular-nums">{fmt(all)}</td>
      <td className="py-1.5 text-right tabular-nums">{fmt(all * share)}</td>
    </tr>
  );
}
