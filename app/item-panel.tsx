"use client";

import { useEffect, useRef, useState } from "react";
import { covers } from "@/lib/cover";
import { isoToDate } from "@/lib/settings";
import type { RankedItem } from "@/lib/vendors";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const shortDate = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, "0")} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

const num = (n: number) => Math.round(n).toLocaleString("en-US");
const weeks = (n: number | null) => (n === null ? "–" : n > 999 ? "999+ wks" : `${n < 10 ? n.toFixed(1) : Math.round(n)} wks`);

export function ActionBadge({ r }: { r: RankedItem }) {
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

/** Side panel for one item: yearly sales chart (issue #5). The order suggestion comes in issue #6. */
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
              {item.vendor}
            </p>
            <h2 className="mt-0.5 text-lg font-semibold text-zinc-900">{item.name}</h2>
            <p className="font-mono text-xs text-zinc-400">{item.code}</p>
          </div>
          <button ref={closeRef} onClick={onClose} aria-label="Close" title="Close (Esc)" className="rounded-md px-2 py-1 text-zinc-500 hover:bg-zinc-100">
            ✕
          </button>
        </div>
        <div className="mt-3">
          <ActionBadge r={r} />
        </div>

        <section className="mt-6">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-zinc-900">Yearly sales (units)</h3>
            <span className={`text-xs ${growth > 0 ? "text-emerald-700" : growth < 0 ? "text-red-700" : "text-zinc-500"}`}>
              {growth > 0 ? "+" : ""}
              {growth}% a year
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
            2026 is scaled up to a full year: {num(item.qty26)} sold by {shortDate(isoToDate(dataDate))}. 2027 = 2026 ×{" "}
            (1 {growth >= 0 ? "+" : "−"} {Math.abs(growth)}%).
          </p>
        </section>

        <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
          <Fact label="Stock" value={`${num(item.stockQty)} units`} warn={item.stockQty <= 0} />
          <Fact label="On order" value={`${num(plan.onOrderQty)} units`} />
          <Fact label="Units / week" value={plan.weeklyDemand ? plan.weeklyDemand.toFixed(1) : "–"} hint="forecast demand" />
          <Fact label="Avg selling price" value={plan.avgPrice ? plan.avgPrice.toFixed(2) : "–"} />
          <Fact label="Spot cover" value={weeks(c.spot)} hint="stock ÷ this month's sales" />
          <Fact label="Forward cover" value={weeks(c.forward)} hint="stock ÷ last 90 days' sales" />
        </dl>

        <p className="mt-6 rounded-md bg-zinc-50 px-4 py-3 text-sm text-zinc-500">
          The suggested order quantity and the reason for it come next (issue #6).
        </p>
      </aside>
    </>
  );
}

type Bar = { year: string; value: number; ytd?: number; note?: string; forecast?: boolean };

/** Plain SVG bar chart; hovering (or tapping, on a phone) a bar shows its value. */
function SalesChart({ years }: { years: Bar[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 360;
  const H = 190;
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
            onClick={() => setHover((h) => (h === i ? null : i))}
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
            {hover === i && (
              <text x={x + barW / 2} y={base - full - 6} textAnchor="middle" fontSize="11" fontWeight="600" fill="#18181b">
                {num(y.value)}
              </text>
            )}
            <text x={x + barW / 2} y={base + 16} textAnchor="middle" fontSize="12" fill="#3f3f46">
              {y.year}
            </text>
            {y.note && (
              <text x={x + barW / 2} y={base + 31} textAnchor="middle" fontSize="10" fill={y.forecast ? "#16a34a" : "#71717a"}>
                {y.note}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function Fact({ label, value, hint, warn }: { label: string; value: string; hint?: string; warn?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-zinc-500">{label}</dt>
      <dd className={`font-semibold tabular-nums ${warn ? "text-red-700" : "text-zinc-900"}`}>{value}</dd>
      {hint && <dd className="text-xs text-zinc-400">{hint}</dd>}
    </div>
  );
}
