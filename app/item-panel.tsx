"use client";

import { useEffect, useRef, useState } from "react";
import { covers, yearOnYear } from "@/lib/cover";
import { lateText, suggest } from "@/lib/explain";
import { isoToDate, leadTimeFor } from "@/lib/settings";
import { addToDraft, removeFromDraft, useDrafts, useSettings } from "@/lib/store";
import { fileCollection } from "@/lib/groups";
import type { RankedItem } from "@/lib/vendors";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2027-04-19" → "19 Apr 2027". */
export const isoShort = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return shortDate(new Date(Date.UTC(y, m - 1, d)));
};

/** Small badge for items with an open order (issue #8). */
export function OnOrderBadge({ qty, eta }: { qty: number; eta: string }) {
  return (
    <span className="whitespace-nowrap rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800">
      On order {Math.round(qty).toLocaleString("en-US")}, ETA {isoShort(eta)}
    </span>
  );
}

export const shortDate = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, "0")} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

const num = (n: number) => Math.round(n).toLocaleString("en-US");
const compact = (n: number) => n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
const weeks = (n: number | null) => (n === null ? "–" : n > 999 ? "999+ wks" : `${n < 10 ? n.toFixed(1) : Math.round(n)} wks`);

export function ActionBadge({ r }: { r: RankedItem }) {
  const p = r.plan;
  switch (r.group) {
    case "order-now":
      return (
        <span className="whitespace-nowrap rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">
          ORDER NOW
          {lateText(-p.weeksUntilOrder!) && <span className="font-normal"> · {lateText(-p.weeksUntilOrder!)}</span>}
        </span>
      );
    case "order-by":
      return (
        <span className="whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
          Order by {shortDate(p.lastOrderDate!)}
        </span>
      );
    case "ok":
      return <span className="text-xs text-emerald-700">ok · order by {shortDate(p.lastOrderDate!)}</span>;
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

/** Side panel for one item: yearly sales chart (issue #5) and order suggestion (issue #6). */
export default function ItemPanel({ r, dataDate, onClose }: { r: RankedItem; dataDate: string; onClose: () => void }) {
  // Close with Esc.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // While the panel is open: keyboard focus starts on its close button, and
  // the page behind it does not scroll.
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const { item, plan } = r;
  const c = covers(item, isoToDate(dataDate));
  const growth = Math.round(plan.growth * 100);

  return (
    <>
      <div className="fixed inset-0 z-20 bg-zinc-900/20" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={item.name}
        className="fixed inset-y-0 right-0 z-30 w-full max-w-md overflow-y-auto border-l border-zinc-200 bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-zinc-500">
              {r.fastSeller && <span className="text-amber-500">★ Fast seller · </span>}
              {item.brand && `${item.brand} · `}
              {item.vendor}
            </p>
            <h2 className="mt-0.5 text-lg font-semibold text-zinc-900">{item.name}</h2>
            <p className="font-mono text-xs text-zinc-400">{item.code}</p>
            {(item.collection || item.itemGroup) && (
              <p className="mt-0.5 text-xs text-zinc-500">
                {[fileCollection(item) && `Collection ${fileCollection(item)}`, item.itemGroup, item.itemClass].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
          <button ref={closeRef} onClick={onClose} aria-label="Close" title="Close (Esc)" className="rounded-md px-2 py-1 text-zinc-500 hover:bg-zinc-100">
            ✕
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <ActionBadge r={r} />
          {r.onOrder && <OnOrderBadge qty={r.onOrder.qty} eta={r.onOrder.eta} />}
        </div>

        <section className="mt-6">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-zinc-900">Yearly sales (units)</h3>
            <span className={`text-xs ${growth > 0 ? "text-emerald-700" : growth < 0 ? "text-red-700" : "text-zinc-500"}`}>
              2027: {growth > 0 ? "+" : ""}
              {growth}% (last year&apos;s growth)
            </span>
          </div>
          <SalesChart
            years={[
              { year: "2023", value: item.qty23 },
              { year: "2024", value: item.qty24 },
              { year: "2025", value: item.qty25 },
              { year: "2026", value: plan.annualised26, ytd: item.qty26, note: "annualised" },
              { year: "2027", value: plan.forecast27, note: "forecast", forecast: true },
            ]}
          />
          <p className="mt-1 text-xs text-zinc-500">
            2026 is scaled up to a full year: {num(item.qty26)} sold by {shortDate(isoToDate(dataDate))}. 2027 repeats last
            year&apos;s growth (2025 → 2026): 2027 = 2026 × (1 {growth >= 0 ? "+" : "−"} {Math.abs(growth)}%).
            {growth === 0 && item.qty25 <= 0 && " No sales in 2025, so no growth is assumed."}
            {growth === 0 && item.qty25 > 0 && item.qty26 <= 0 && " No sales in 2026 so far, so no growth is assumed."}
            {(plan.growth === 1 || plan.growth === -0.5) && " Growth is capped at −50% … +100%."}
          </p>
        </section>

        <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
          <Fact label="Stock" value={`${num(item.stockQty)} units`} warn={item.stockQty <= 0} />
          <Fact
            label="On order"
            value={`${num(plan.onOrderQty)} units`}
            hint={r.onOrder ? `ETA ${isoShort(r.onOrder.eta)}` : "no open orders"}
          />
          <Fact label="Units / week" value={plan.weeklyDemand ? plan.weeklyDemand.toFixed(1) : "–"} hint="forecast demand" />
          <Fact label="Avg selling price" value={plan.avgPrice ? plan.avgPrice.toFixed(2) : "–"} />
          <Fact label="Spot cover" value={weeks(c.spot)} hint="stock ÷ this month's sales" />
          <Fact label="Forward cover" value={weeks(c.forward)} hint="stock ÷ last 90 days' sales" />
        </dl>

        <OrderSuggestion r={r} />
        <OpenToBuy r={r} />
      </aside>
    </>
  );
}

/** How much to order, when, and why (issue #6), with "Add to order". */
function OrderSuggestion({ r }: { r: RankedItem }) {
  const settings = useSettings();
  const drafts = useDrafts();
  const s = suggest(r.plan, {
    leadTimeWeeks: leadTimeFor(r.item.vendor, settings).weeks,
    safetyWeeks: settings.safetyWeeks,
    orderCoverWeeks: settings.orderCoverWeeks,
  });
  const inDraft = drafts[r.item.vendor]?.[r.key];
  const suggestedQty = s.kind === "order" ? s.qty : 0;

  // Shown whenever the item is in the draft, even if it no longer needs ordering,
  // so a line can always be removed or brought up to date.
  const draftRow = inDraft && (
    <div className="mt-4 space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium text-emerald-700">
          ✓ In {r.item.vendor}&apos;s draft order ({num(inDraft.qty)} units)
        </span>
        <button onClick={() => removeFromDraft(r.item.vendor, r.key)} className="text-zinc-500 underline hover:text-zinc-800">
          Remove
        </button>
      </div>
      {suggestedQty > 0 && suggestedQty !== inDraft.qty && (
        <div className="flex flex-wrap items-center gap-3 rounded-md bg-amber-50 px-3 py-2 text-amber-800">
          <span>The suggestion is now {num(suggestedQty)} units.</span>
          <button
            onClick={() => addToDraft(r.item.vendor, r.key, { ...inDraft, qty: suggestedQty, unitCost: r.item.unitCost })}
            className="font-medium underline hover:text-amber-950"
          >
            Update to {num(suggestedQty)}
          </button>
        </div>
      )}
      {suggestedQty <= 0 && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-800">This item no longer needs ordering. Consider removing it.</p>
      )}
    </div>
  );

  if (s.kind === "none") {
    return (
      <section className="mt-6 rounded-lg border border-zinc-200 p-4">
        <h3 className="text-sm font-semibold text-zinc-900">Order suggestion</h3>
        <p className="mt-1 text-sm text-zinc-600">{s.reason}</p>
        {draftRow}
      </section>
    );
  }

  const late = s.when.now;
  const lateNote = s.when.now ? lateText(s.when.weeksLate) : "";
  return (
    <section className={`mt-6 rounded-lg border p-4 ${late ? "border-red-200 bg-red-50" : "border-zinc-200"}`}>
      <h3 className="text-sm font-semibold text-zinc-900">Order suggestion</h3>
      <p className="mt-2 text-base text-zinc-900">
        Suggested order: <span className="font-bold tabular-nums">{num(s.qty)} units</span>{" "}
        <span className="text-sm text-zinc-600">({compact(s.value)} at cost)</span>
      </p>
      <p className={`mt-1 text-sm font-semibold ${late ? "text-red-700" : "text-zinc-800"}`}>
        {s.when.now ? `Place order: NOW${lateNote ? ` (${lateNote})` : ""}` : `Place order by ${shortDate(s.when.date)}`}
      </p>
      {s.risk && s.risk.weeksOutOfStock > 0 && (
        <p className="mt-1 text-sm text-red-700">
          Expected out of stock: {s.risk.weeksOutOfStock.toFixed(1)} wks · Sales at risk: {compact(s.risk.salesAtRisk)}
        </p>
      )}
      <p className="mt-3 text-xs leading-5 text-zinc-600">
        <span className="font-semibold text-zinc-700">Why: </span>
        {s.why}
      </p>
      {draftRow || (
        <div className="mt-4">
          <button
            disabled={s.qty <= 0}
            onClick={() =>
              addToDraft(r.item.vendor, r.key, { code: r.item.code, name: r.item.name, qty: s.qty, unitCost: r.item.unitCost })
            }
            className="rounded-md bg-violet-700 px-4 py-2 text-sm font-medium text-white hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {s.qty > 0 ? "Add to order" : "Nothing to order yet"}
          </button>
        </div>
      )}
    </section>
  );
}

/** Open to buy for the OTB period and the markdown on excess stock (owner's rules). */
function OpenToBuy({ r }: { r: RankedItem }) {
  const settings = useSettings();
  const o = r.otb;
  const signed = (n: number) => (n < 0 ? `−${num(-n)}` : num(n));
  return (
    <section className="mt-4 rounded-lg border border-zinc-200 p-4">
      <h3 className="text-sm font-semibold text-zinc-900">Open to buy (next {settings.otbWeeks} weeks)</h3>
      <dl className="mt-2 grid grid-cols-3 gap-3 text-sm">
        <Fact label="OTB qty" value={`${signed(o.qty)} units`} />
        <Fact label="OTB at cost" value={o.cost < 0 ? `−${compact(-o.cost)}` : compact(o.cost)} />
        <Fact
          label={`${settings.markdownPct}% markdown`}
          value={o.markdownQty > 0 ? `${num(o.markdownQty)} units` : "none"}
          hint={o.markdownQty > 0 ? `gives away ${compact(o.markdownCost)}` : undefined}
        />
      </dl>
      <p className="mt-3 text-xs leading-5 text-zinc-600">
        <span className="font-semibold text-zinc-700">How: </span>
        {num(o.plannedSales)} planned sales ({settings.otbWeeks} wks × {r.plan.weeklyDemand.toFixed(1)}/wk) +{" "}
        {num(o.closingStock)} closing stock ({settings.safetyWeeks} wks) − {num(r.plan.stockQty)} stock −{" "}
        {num(r.plan.onOrderQty)} on order = {signed(o.qty)}.{" "}
        {o.qty < 0
          ? `That is more than will sell; the ${num(o.markdownQty)} excess units in stock are the markdown qty.`
          : "Still to buy for this period."}
      </p>
    </section>
  );
}

export type Bar = { year: string; value: number; ytd?: number; note?: string; forecast?: boolean };

/**
 * Plain SVG bar chart. Each bar shows its units on top and, under the year,
 * the change against the year before. Hovering or tapping a bar highlights it.
 */
export function SalesChart({ years, onPick }: { years: Bar[]; /** Told which bar is hovered or tapped (null = none). */ onPick?: (i: number | null) => void }) {
  const [hover, setHoverState] = useState<number | null>(null);
  const setHover = (next: number | null) => {
    setHoverState(next);
    onPick?.(next);
  };
  const yoy = yearOnYear(years.map((y) => y.value));
  const W = 360;
  const H = 205;
  const top = 22;
  const base = 150;
  const max = Math.max(1, ...years.map((y) => y.value));
  const slot = W / years.length;
  const barW = slot * 0.5;
  const h = (v: number) => (Math.max(v, 0) / max) * (base - top);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img" aria-label="Units sold per year">
      <line x1="0" x2={W} y1={base} y2={base} stroke="#e4e4e7" />
      {years.map((y, i) => {
        const x = i * slot + (slot - barW) / 2;
        const full = h(y.value);
        const solid = y.ytd !== undefined ? h(Math.min(y.ytd, y.value)) : full;
        const colour = y.forecast ? "#16a34a" : "#f59e0b";
        const label = y.ytd !== undefined ? `${num(y.value)} (${num(y.ytd)} so far)` : num(y.value);
        return (
          <g
            key={y.year}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            onClick={() => setHover(hover === i ? null : i)}
            className="cursor-pointer"
          >
            <title>{`${y.year}${y.note ? ` (${y.note})` : ""}: ${label} units`}</title>
            {/* invisible hit area so the whole column reacts to hover */}
            <rect x={i * slot} y={0} width={slot} height={base} fill="transparent" />
            {/* annualised part of 2026 drawn lighter, on top of what was really sold */}
            {full > solid && (
              <rect x={x} y={base - full} width={barW} height={full - solid} fill={colour} opacity={hover === null || hover === i ? 0.35 : 0.2} rx={2} />
            )}
            <rect x={x} y={base - solid} width={barW} height={solid} fill={colour} opacity={hover === null || hover === i ? 1 : 0.6} rx={2} />
            {/* units sold (or forecast) above every bar; hovering makes it bold */}
            <text
              x={x + barW / 2}
              y={base - full - 5}
              textAnchor="middle"
              fontSize="10.5"
              fontWeight={hover === i ? 700 : 500}
              fill={y.forecast ? "#15803d" : "#3f3f46"}
            >
              {num(y.value)}
            </text>
            <text x={x + barW / 2} y={base + 16} textAnchor="middle" fontSize="12" fill="#3f3f46">
              {y.year}
            </text>
            <text
              x={x + barW / 2}
              y={base + 31}
              textAnchor="middle"
              fontSize="10"
              fontWeight="600"
              fill={yoy[i] === null ? "#a1a1aa" : yoy[i]! >= 0 ? "#15803d" : "#b91c1c"}
            >
              {yoy[i] === null ? (i > 0 && y.value > 0 ? "new" : "") : `${yoy[i]! >= 0 ? "+" : "−"}${Math.abs(Math.round(yoy[i]! * 100))}%`}
            </text>
            {y.note && (
              <text x={x + barW / 2} y={base + 45} textAnchor="middle" fontSize="10" fill={y.forecast ? "#16a34a" : "#71717a"}>
                {y.note}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function Fact({ label, value, hint, warn }: { label: string; value: string; hint?: string; warn?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-zinc-500">{label}</dt>
      <dd className={`font-semibold tabular-nums ${warn ? "text-red-700" : "text-zinc-900"}`}>{value}</dd>
      {hint && <dd className="text-xs text-zinc-400">{hint}</dd>}
    </div>
  );
}
