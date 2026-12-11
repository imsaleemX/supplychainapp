"use client";

import Link from "next/link";
import { Fragment, useMemo, useRef, useState } from "react";
import { daysOverdue, lineId, lineValue, orderTotal, type Order } from "@/lib/orders";
import { setOrderStatus, sharedEnabled, useData, useOrders, useToday } from "@/lib/store";
import { openOrdersFor } from "@/lib/vendors";
import { isoShort } from "../item-panel";

const num = (n: number) => Math.round(n).toLocaleString("en-US");
const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = (n: number) => n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
const units = (o: Order) => o.lines.reduce((t, l) => t + l.qty, 0);

/** Open orders (issue #8): what is already coming, when, and marking it received. */
export default function OrdersView() {
  const orders = useOrders();
  // Today is only known in the browser; until then nothing is shown as overdue.
  const today = useToday();
  const [expanded, setExpanded] = useState<string | null>(null);
  // What the tiles show in the "Coming in" list: all (by ETA), only overdue, or biggest value first.
  const [view, setView] = useState<"all" | "overdue" | "value">("all");
  const listRef = useRef<HTMLElement>(null);
  const pick = (v: typeof view) => {
    setView((cur) => (cur === v ? "all" : v));
    listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Open order lines that match no item in the latest upload: they don't count
  // as on order, so ordering again would be suggested. Shown as a warning.
  const data = useData({ allBrands: true });
  const unmatched = useMemo(
    () => (data.status === "ready" ? openOrdersFor(data.items, orders).unmatched : new Set<string>()),
    [data, orders],
  );
  const unmatchedIn = (o: Order) => o.lines.filter((l) => unmatched.has(lineId(o.id, l.key))).length;

  const overdue = (o: Order) => (today ? daysOverdue(o, today) : 0);
  const open = orders.filter((o) => o.status === "open").sort((a, b) => a.eta.localeCompare(b.eta));
  const received = orders
    .filter((o) => o.status === "received")
    .sort((a, b) => (b.receivedDate ?? "").localeCompare(a.receivedDate ?? ""));
  const lateCount = open.filter((o) => overdue(o) > 0).length;
  const openValue = open.reduce((t, o) => t + orderTotal(o.lines), 0);
  const shown =
    view === "overdue"
      ? open.filter((o) => overdue(o) > 0)
      : view === "value"
        ? [...open].sort((a, b) => orderTotal(b.lines) - orderTotal(a.lines))
        : open;

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-widest text-violet-700">Supply Chain Manager</p>
        <h1 className="mt-1 text-2xl font-bold text-zinc-900">Open orders</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Confirmed orders count as stock that is coming, until you mark them received. {sharedEnabled ? "Shared with the commercial team." : "Saved in this browser."}
        </p>
      </header>

      <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Tile
          label="Open orders"
          value={String(open.length)}
          sub={`${num(open.reduce((t, o) => t + units(o), 0))} units coming`}
          active={false}
          hint="Show all open orders, earliest ETA first"
          onClick={() => {
            setView("all");
            listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
        />
        <Tile label="Value on order" value={compact(openValue)} sub="at cost" active={view === "value"} hint="Show the biggest orders first" onClick={() => pick("value")} />
        <Tile
          label="Overdue"
          value={String(lateCount)}
          sub="past their ETA and not received"
          tone={lateCount ? "text-red-700" : "text-zinc-900"}
          active={view === "overdue"}
          hint="Show only overdue orders"
          onClick={() => pick("overdue")}
        />
      </section>

      {data.status === "empty" && open.length > 0 && (
        <p className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          No Excel uploaded yet. Upload it on the Vendors page to check that every order line still matches an item.
        </p>
      )}

      <section ref={listRef} className="mt-6 scroll-mt-4 rounded-lg border border-zinc-200 bg-white">
        <h2 className="flex flex-wrap items-center gap-3 border-b border-zinc-200 px-4 py-3 text-sm font-semibold text-zinc-900">
          Coming in ({view === "overdue" ? "overdue only" : view === "value" ? "biggest value first" : "earliest ETA first"})
          {view !== "all" && (
            <button onClick={() => setView("all")} className="text-xs font-normal text-violet-700 hover:underline">
              Show all
            </button>
          )}
        </h2>
        {open.length === 0 ? (
          <p className="p-8 text-center text-sm text-zinc-500">
            No open orders. Pick a vendor on the{" "}
            <Link href="/" className="font-medium text-violet-700 hover:underline">
              Vendors
            </Link>{" "}
            page and use <span className="font-medium">Generate order</span>.
          </p>
        ) : (
          <OrderTable
            orders={shown}
            overdue={overdue}
            unmatched={unmatched}
            unmatchedIn={unmatchedIn}
            expanded={expanded}
            onToggle={(id) => setExpanded((e) => (e === id ? null : id))}
            action={(o) => (
              <button
                onClick={() => setOrderStatus(o.id, "received")}
                className="whitespace-nowrap rounded-md bg-violet-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-800"
              >
                Mark received
              </button>
            )}
          />
        )}
      </section>

      {received.length > 0 && (
        <section className="mt-6 rounded-lg border border-zinc-200 bg-white">
          <h2 className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold text-zinc-900">Received</h2>
          <p className="px-4 pt-3 text-xs text-zinc-500">
            These no longer count as on order. Their stock shows up with your next Excel upload.
          </p>
          <OrderTable
            orders={received}
            overdue={() => 0}
            unmatched={new Set()}
            unmatchedIn={() => 0}
            expanded={expanded}
            onToggle={(id) => setExpanded((e) => (e === id ? null : id))}
            action={(o) => (
              <span className="flex items-center gap-3 whitespace-nowrap text-xs">
                <span className="text-emerald-700">✓ {o.receivedDate ? isoShort(o.receivedDate) : "received"}</span>
                <button onClick={() => setOrderStatus(o.id, "open")} className="text-zinc-500 underline hover:text-zinc-800">
                  Undo
                </button>
              </span>
            )}
          />
        </section>
      )}
    </main>
  );
}

function OrderTable({
  orders,
  overdue,
  unmatched,
  unmatchedIn,
  expanded,
  onToggle,
  action,
}: {
  orders: Order[];
  overdue: (o: Order) => number;
  unmatched: Set<string>;
  unmatchedIn: (o: Order) => number;
  expanded: string | null;
  onToggle: (id: string) => void;
  action: (o: Order) => React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
          <tr>
            <th className="px-4 py-2 font-medium">Vendor</th>
            <th className="px-4 py-2 font-medium">Placed</th>
            <th className="px-4 py-2 font-medium">ETA</th>
            <th className="px-4 py-2 text-right font-medium">Lines</th>
            <th className="px-4 py-2 text-right font-medium">Units</th>
            <th className="px-4 py-2 text-right font-medium">Value</th>
            <th className="px-4 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {orders.map((o) => {
            const late = overdue(o);
            const lost = unmatchedIn(o);
            const isOpen = expanded === o.id;
            return (
              <Fragment key={o.id}>
                <tr className={late ? "bg-red-50" : ""}>
                  <td className="max-w-72 px-4 py-2">
                    <Link
                      href={`/?vendor=${encodeURIComponent(o.vendor)}`}
                      className="block truncate font-medium text-zinc-900 hover:text-violet-700"
                      title={o.vendor}
                    >
                      {o.vendor}
                    </Link>
                    {lost > 0 && (
                      <span
                        className="mt-0.5 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800"
                        title="These lines match no item in the latest Excel upload, so they don't count as on order."
                      >
                        ⚠ {lost} {lost === 1 ? "line" : "lines"} not in latest upload
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-zinc-600">{isoShort(o.placedDate)}</td>
                  <td className="whitespace-nowrap px-4 py-2">
                    <span className={late ? "font-semibold text-red-700" : "text-zinc-800"}>{isoShort(o.eta)}</span>
                    {late > 0 && (
                      <span className="ml-2 rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">
                        {late} {late === 1 ? "day" : "days"} late
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-right">
                    <button
                      onClick={() => onToggle(o.id)}
                      aria-expanded={isOpen}
                      className="tabular-nums text-violet-700 hover:underline"
                      title={isOpen ? "Hide lines" : "Show lines"}
                    >
                      {o.lines.length} {isOpen ? "▾" : "▸"}
                    </button>
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{num(units(o))}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{money(orderTotal(o.lines))}</td>
                  <td className="px-4 py-2 text-right">{action(o)}</td>
                </tr>
                {isOpen && (
                  <tr>
                    <td colSpan={7} className="bg-zinc-50 px-4 py-3">
                      <table className="w-full text-xs">
                        <thead className="text-left text-zinc-500">
                          <tr>
                            <th className="py-1 font-medium">Item code</th>
                            <th className="py-1 font-medium">Item</th>
                            <th className="py-1 text-right font-medium">Qty</th>
                            <th className="py-1 text-right font-medium">Unit cost</th>
                            <th className="py-1 text-right font-medium">Value</th>
                          </tr>
                        </thead>
                        <tbody>
                          {o.lines.map((l) => (
                            <tr key={l.key}>
                              <td className="py-1 font-mono text-zinc-500">{l.code || "–"}</td>
                              <td className="max-w-96 truncate py-1 text-zinc-800" title={l.name}>
                                {l.name}
                                {unmatched.has(lineId(o.id, l.key)) && (
                                  <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">
                                    not in latest upload: not counted as on order
                                  </span>
                                )}
                              </td>
                              <td className="py-1 text-right tabular-nums">{num(l.qty)}</td>
                              <td className="py-1 text-right tabular-nums">{money(l.unitCost)}</td>
                              <td className="py-1 text-right tabular-nums">{money(lineValue(l))}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Tile(props: { label: string; value: string; sub: string; tone?: string; active: boolean; hint: string; onClick: () => void }) {
  return (
    <button
      onClick={props.onClick}
      aria-pressed={props.active}
      title={props.active ? "Click again to show all open orders" : props.hint}
      className={`group rounded-lg border bg-white p-4 text-left transition hover:border-violet-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-violet-600 ${props.active ? "border-violet-600 ring-2 ring-violet-200" : "border-zinc-200"}`}
    >
      <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-zinc-500">
        {props.label}
        <span className={`normal-case tracking-normal text-violet-700 transition ${props.active ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
          {props.active ? "Showing ✓" : "View list →"}
        </span>
      </div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${props.tone ?? "text-zinc-900"}`}>{props.value}</div>
      <div className="mt-1 text-xs text-zinc-500">{props.sub}</div>
    </button>
  );
}
