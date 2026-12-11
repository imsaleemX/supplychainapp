"use client";

import Link from "next/link";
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
              {growth}% (growth set in Settings)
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
            2026 is scaled up to a full year: {num(item.qty26)} sold by {shortDate(isoToDate(dataDate))}. 2027 = 2026 × (1{" "}
            {growth >= 0 ? "+" : "−"} {Math.abs(growth)}%), the growth set in Settings. Earlier years are shown for reference only.
          </p>
        </section>

        <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
          <Fact
            label="Stock"
            value={`${num(item.stockQty)} units`}
            warn={item.stockQty <= 0}
            explain={<>Stock in the file on {shortDate(isoToDate(dataDate))}: {num(item.stockQty)} units, {compact(item.stockValue)} at cost.</>}
          />
          <Fact
            label="On order"
            value={`${num(plan.onOrderQty)} units`}
            hint={r.onOrder ? `ETA ${isoShort(r.onOrder.eta)}` : "no open orders"}
            explain={
              <>
                Confirmed orders not yet marked received{r.onOrder ? `: ${num(r.onOrder.qty)} units, first ETA ${isoShort(r.onOrder.eta)}` : ": none"}. They count as
                stock that is coming.{" "}
                <Link href="/orders" className="font-medium text-violet-700 hover:underline">
                  See open orders →
                </Link>
              </>
            }
          />
          <Fact
            label="Units / week"
            value={plan.weeklyDemand ? plan.weeklyDemand.toFixed(1) : "–"}
            hint="forecast demand"
            explain={
              <>
                2026 so far {num(item.qty26)} units → {num(plan.annualised26)} for the full year × (1 {growth >= 0 ? "+" : "−"} {Math.abs(growth)}%) ={" "}
                {num(plan.forecast27)} for 2027 ÷ 52 weeks = {(plan.forecast27 / 52).toFixed(1)} an average week
                {Math.abs(plan.seasonFactor - 1) >= 0.005 ? (
                  <>
                    {" "}
                    × {plan.seasonFactor.toFixed(2)} for Ramadan / Hajj over this order&apos;s weeks ={" "}
                  </>
                ) : (
                  " = "
                )}
                {plan.weeklyDemand.toFixed(1)} a week.
              </>
            }
          />
          <Fact
            label="Avg selling price"
            value={plan.avgPrice ? plan.avgPrice.toFixed(2) : "–"}
            explain={
              item.qty26 > 0 ? (
                <>
                  Sales 2026 {compact(item.sales26)} ÷ {num(item.qty26)} units sold = {plan.avgPrice.toFixed(2)} a unit.
                </>
              ) : (
                <>No units sold in 2026, so there is no average price.</>
              )
            }
          />
          <Fact
            label="Spot cover"
            value={weeks(c.spot)}
            hint="stock ÷ this month's sales"
            explain={<>Stock at cost {compact(item.stockValue)} ÷ this month&apos;s sales cost a week ({compact(item.salesCostMtd)} over {isoToDate(dataDate).getUTCDate()} days × 7).</>}
          />
          <Fact
            label="Forward cover"
            value={weeks(c.forward)}
            hint="stock ÷ last 90 days' sales"
            explain={<>Stock at cost {compact(item.stockValue)} ÷ the last 90 days&apos; sales cost a week ({compact(item.salesCost90)} ÷ 12.9 weeks).</>}
          />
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

/**
 * One number in a panel. With `explain`, the number is a button: clicking it
 * opens a short note on how it is worked out (and links, if any).
 */
export function Fact({
  label,
  value,
  hint,
  warn,
  explain,
}: {
  label: string;
  value: string;
  hint?: string;
  warn?: boolean;
  explain?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const body = (
    <>
      <dt className="text-xs text-zinc-500">
        {label}
        {explain && (
          <span aria-hidden="true" className={`ml-1 ${open ? "text-violet-700" : "text-zinc-300"}`}>
            ⓘ
          </span>
        )}
      </dt>
      <dd className={`font-semibold tabular-nums ${warn ? "text-red-700" : "text-zinc-900"}`}>{value}</dd>
      {hint && <dd className="text-xs text-zinc-400">{hint}</dd>}
    </>
  );
  if (!explain) return <div>{body}</div>;
  return (
    <div className={open ? "col-span-full" : ""}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={open ? "Hide how this is worked out" : "Show how this is worked out"}
        className={`-mx-2 -my-1 block rounded-md px-2 py-1 text-left transition hover:bg-violet-50 ${open ? "bg-violet-50" : ""}`}
      >
        {body}
      </button>
      {open && <div className="mt-1 rounded-md border border-violet-100 bg-white px-3 py-2 text-xs leading-relaxed text-zinc-600">{explain}</div>}
    </div>
  );
}
