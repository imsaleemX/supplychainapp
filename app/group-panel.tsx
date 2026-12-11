"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { isoToDate } from "@/lib/settings";
import { useSettings } from "@/lib/store";
import type { RankedItem } from "@/lib/vendors";
import { ActionBadge, Fact, OnOrderBadge, SalesChart, shortDate } from "./item-panel";

const num = (n: number) => Math.round(n).toLocaleString("en-US");
const compact = (n: number) => n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
const weeks = (n: number | null) => (n === null ? "–" : n > 999 ? "999+ wks" : `${n < 10 ? n.toFixed(1) : Math.round(n)} wks`);

/**
 * Side panel for one collection (several SKUs of one design): the yearly sales
 * of all its SKUs added up, its stock, order and open-to-buy totals, and the
 * SKUs themselves; clicking a SKU opens its own item panel.
 */
export default function GroupPanel({
  name,
  vendor,
  members,
  dataDate,
  onClose,
  onOpenItem,
}: {
  name: string;
  vendor: string;
  members: RankedItem[];
  dataDate: string;
  onClose: () => void;
  onOpenItem: (key: string) => void;
}) {
  const settings = useSettings();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const sum = (f: (r: RankedItem) => number) => members.reduce((s, r) => s + f(r), 0);
  const qty26 = sum((r) => r.item.qty26);
  const annualised26 = sum((r) => r.plan.annualised26);
  const forecast27 = sum((r) => r.plan.forecast27);
  const growth = annualised26 > 0 ? Math.round((forecast27 / annualised26 - 1) * 100) : 0;
  const stockQty = sum((r) => r.item.stockQty);
  const stockValue = sum((r) => r.item.stockValue);
  const weekly = sum((r) => r.plan.weeklyDemand);
  const onOrder = sum((r) => r.plan.onOrderQty);
  const toOrder = members.filter((r) => r.plan.action === "Order now");
  const otbQty = sum((r) => Math.max(r.otb.qty, 0));
  const otbCost = sum((r) => Math.max(r.otb.cost, 0));
  const markdownQty = sum((r) => r.otb.markdownQty);
  // Weeks the stock (plus what is on order) lasts at the collection's planned sales.
  const weeksLeft = weekly > 0 ? (sum((r) => r.plan.stockQty) + onOrder) / weekly : null;

  return (
    <>
      <div className="fixed inset-0 z-20 bg-zinc-900/20" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={name}
        className="fixed inset-y-0 right-0 z-30 w-full max-w-md overflow-y-auto border-l border-zinc-200 bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-zinc-500">Collection · {vendor}</p>
            <h2 className="mt-0.5 text-lg font-semibold text-zinc-900">{name}</h2>
            <p className="text-xs text-zinc-500">{members.length} SKUs added together</p>
          </div>
          <button ref={closeRef} onClick={onClose} aria-label="Close" title="Close (Esc)" className="rounded-md px-2 py-1 text-zinc-500 hover:bg-zinc-100">
            ✕
          </button>
        </div>

        <section className="mt-6">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-zinc-900">Yearly sales, all SKUs (units)</h3>
            <span className={`text-xs ${growth > 0 ? "text-emerald-700" : growth < 0 ? "text-red-700" : "text-zinc-500"}`}>
              2027: {growth > 0 ? "+" : ""}
              {growth}%
            </span>
          </div>
          <SalesChart
            years={[
              { year: "2023", value: sum((r) => r.item.qty23) },
              { year: "2024", value: sum((r) => r.item.qty24) },
              { year: "2025", value: sum((r) => r.item.qty25) },
              { year: "2026", value: annualised26, ytd: qty26, note: "annualised" },
              { year: "2027", value: forecast27, note: "forecast", forecast: true },
            ]}
          />
          <p className="mt-1 text-xs text-zinc-500">
            {num(qty26)} sold by {shortDate(isoToDate(dataDate))}. 2027 adds up each SKU&apos;s forecast (2026 × the growth set in Settings).
          </p>
        </section>

        <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
          <Fact
            label="Stock"
            value={`${num(stockQty)} units`}
            hint={`${compact(stockValue)} at cost`}
            warn={stockQty <= 0}
            explain={<>The stock of all {members.length} SKUs in this collection added up, from the file on {shortDate(isoToDate(dataDate))}.</>}
          />
          <Fact
            label="On order"
            value={`${num(onOrder)} units`}
            explain={
              <>
                Confirmed orders for these SKUs not yet marked received.{" "}
                <Link href="/orders" className="font-medium text-violet-700 hover:underline">
                  See open orders →
                </Link>
              </>
            }
          />
          <Fact
            label="Units / week"
            value={weekly ? weekly.toFixed(1) : "–"}
            hint="forecast demand"
            explain={<>Each SKU&apos;s forecast a week (2026 pace × the growth set in Settings, shaped by Ramadan / Hajj over the order&apos;s weeks), added up. Open a SKU below to see its numbers.</>}
          />
          <Fact
            label="Stock lasts"
            value={weeks(weeksLeft)}
            hint="stock + on order ÷ units/week"
            explain={
              weeksLeft === null ? (
                <>Nothing is forecast to sell, so the stock does not run down.</>
              ) : (
                <>
                  ({num(stockQty)} in stock + {num(onOrder)} on order) ÷ {weekly.toFixed(1)} a week = {weeks(weeksLeft)}.
                </>
              )
            }
          />
          <Fact
            label="Order now"
            value={toOrder.length ? `${num(sum((r) => (r.plan.action === "Order now" ? r.plan.suggestedQty : 0)))} units` : "nothing"}
            hint={toOrder.length ? `${toOrder.length} of ${members.length} SKUs` : undefined}
            warn={toOrder.length > 0}
          />
          <Fact label={`OTB (${settings.otbWeeks} wks)`} value={`${num(otbQty)} units`} hint={`${compact(otbCost)} at cost`} />
          <Fact
            label={`${settings.markdownPct}% markdown`}
            value={markdownQty > 0 ? `${num(markdownQty)} units` : "none"}
          />
        </dl>

        <section className="mt-6">
          <h3 className="text-sm font-semibold text-zinc-900">SKUs</h3>
          <ul className="mt-2 divide-y divide-zinc-100 rounded-lg border border-zinc-200">
            {members.map((r) => (
              <li key={r.key}>
                <button onClick={() => onOpenItem(r.key)} className="w-full px-3 py-2 text-left text-sm hover:bg-violet-50" title="Show this SKU's details">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs text-zinc-500">{r.item.code}</span>
                    <ActionBadge r={r} />
                  </div>
                  <div className="truncate text-zinc-800" title={r.item.name}>
                    {r.item.name}
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-zinc-500">
                    <span>Stock {num(r.item.stockQty)}</span>
                    <span>{r.plan.weeklyDemand.toFixed(1)}/wk</span>
                    <span>2026: {num(r.item.qty26)} sold</span>
                    {r.onOrder && <OnOrderBadge qty={r.onOrder.qty} eta={r.onOrder.eta} />}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </>
  );
}

