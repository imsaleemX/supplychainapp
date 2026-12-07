// Draft and confirmed orders (issue #7). Pure functions so they can be tested;
// saving in the browser lives in lib/store.ts.

import type { DraftLine } from "./drafts.ts";
import type { RankedItem } from "./vendors.ts";
import type { Cell } from "./xlsx.ts";

/** A new draft is pre-filled with ORDER NOW items plus items to order within this many weeks. */
export const PREFILL_WEEKS = 4;

export type OrderLine = DraftLine & { key: string };

export type Order = {
  id: string;
  vendor: string;
  /** Date the order was confirmed, YYYY-MM-DD. */
  placedDate: string;
  leadTimeWeeks: number;
  /** Expected arrival in the warehouse: placed date + lead time, YYYY-MM-DD. */
  eta: string;
  lines: OrderLine[];
  /** "open" until marked received (issue #8). */
  status: "open" | "received";
  /** Date it was marked received, YYYY-MM-DD. */
  receivedDate?: string;
};

/** One open order's quantity for an item and when it is expected. */
export type Arrival = { qty: number; eta: string };

/** Row key → total on open orders, the earliest ETA, and each order's arrival. */
export type OnOrder = Map<string, { qty: number; eta: string; arrivals?: Arrival[] }>;

/** An item row in the current data: its unique key, item code, vendor and name (used to match order lines safely). */
export type OrderRow = { key: string; code: string; vendor: string; name: string };

/** Id of one order line, for flagging lines that match no item. */
export const lineId = (orderId: string, lineKey: string) => `${orderId}\u0000${lineKey}`;

/**
 * Matches the open (not yet received) order lines to the item rows of the
 * current data. These quantities count as stock already coming.
 * A line matches its row by row key (vendor + code + name). If the item or the
 * vendor was renamed in a later upload, it matches by item code instead, but
 * only when that is safe: the code belongs to exactly one item in the data,
 * and that item still has the same vendor or the same name as the order line.
 * Anything else is returned in `unmatched`, so it can be flagged instead of
 * being counted against the wrong item or silently not counted.
 */
export function matchOpenOrders(rows: OrderRow[], orders: Order[]): { onOrder: OnOrder; unmatched: Set<string> } {
  const keys = new Set(rows.map((r) => r.key));
  // Item codes that appear exactly once in the data (shared codes are never used to match).
  const codeCount = new Map<string, number>();
  for (const r of rows) if (r.code) codeCount.set(r.code, (codeCount.get(r.code) ?? 0) + 1);
  const byCode = new Map<string, OrderRow>();
  for (const r of rows) if (r.code && codeCount.get(r.code) === 1) byCode.set(r.code, r);
  const byCodeSafely = (vendor: string, l: OrderLine) => {
    const row = l.code ? byCode.get(l.code) : undefined;
    return row && (row.vendor === vendor || row.name === l.name) ? row.key : undefined;
  };

  const onOrder: OnOrder = new Map();
  const unmatched = new Set<string>();
  for (const o of orders) {
    if (o.status !== "open") continue;
    for (const l of o.lines) {
      const key = keys.has(l.key) ? l.key : byCodeSafely(o.vendor, l);
      if (!key) {
        unmatched.add(lineId(o.id, l.key));
        continue;
      }
      const cur = onOrder.get(key);
      const arrival = { qty: l.qty, eta: o.eta };
      onOrder.set(
        key,
        cur
          ? { qty: cur.qty + l.qty, eta: o.eta < cur.eta ? o.eta : cur.eta, arrivals: [...(cur.arrivals ?? []), arrival] }
          : { qty: l.qty, eta: o.eta, arrivals: [arrival] },
      );
    }
  }
  return { onOrder, unmatched };
}

/** Days an open order is past its ETA (0 when not late or already received). */
export function daysOverdue(o: Order, today: string): number {
  if (o.status !== "open" || o.eta >= today) return 0;
  const [y1, m1, d1] = o.eta.split("-").map(Number);
  const [y2, m2, d2] = today.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** Marks an order received (or open again, to undo). */
export function withStatus(orders: Order[], id: string, status: Order["status"], today: string): Order[] {
  return orders.map((o) =>
    o.id !== id ? o : status === "received" ? { ...o, status, receivedDate: today } : { ...o, status, receivedDate: undefined },
  );
}

/** Lines a new draft starts with: ORDER NOW, and orders due within 4 weeks, that have something to order. */
export function prefillLines(ranked: RankedItem[]): Record<string, DraftLine> {
  const lines: Record<string, DraftLine> = {};
  for (const r of ranked) {
    const p = r.plan;
    const due =
      p.action === "Order now" ||
      (p.action === "Order by" && p.weeksUntilOrder !== null && p.weeksUntilOrder <= PREFILL_WEEKS);
    if (due && p.suggestedQty > 0) {
      lines[r.key] = { code: r.item.code, name: r.item.name, qty: p.suggestedQty, unitCost: r.item.unitCost };
    }
  }
  return lines;
}

/** Money rounded to cents, as the supplier sees it. */
export const cents = (n: number) => Math.round(n * 100) / 100;
/** Line value = qty × unit cost rounded to cents, so every row adds up on paper. */
export const lineValue = (l: DraftLine) => cents(l.qty * cents(l.unitCost));
/** Total = sum of the line values shown, so it matches the rows exactly. */
export const orderTotal = (lines: DraftLine[]) => cents(lines.reduce((t, l) => t + lineValue(l), 0));

/** A quantity typed by the user: a whole number above 0, or null if not valid. */
export function parseQty(text: string): number | null {
  const t = text.trim().replace(/,/g, "");
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && Number.isSafeInteger(n) ? n : null;
}

/** YYYY-MM-DD plus a number of weeks (calendar days, no time zone shifts). */
export function addWeeks(iso: string, weeks: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + Math.round(weeks * 7)));
  return date.toISOString().slice(0, 10);
}

/** "Vendor Name 2026-12-07.xlsx", without characters that file names can't have. */
export function orderFileName(vendor: string, date: string): string {
  const safe = vendor.replace(/[\\/:*?"<>|\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim() || "Order";
  return `${safe} ${date}.xlsx`;
}

/** Rows for the Excel export: header, one row per line, then a total. */
export function orderSheetRows(lines: DraftLine[]): Cell[][] {
  return [
    ["Item Code", "Item", "Qty", "Unit Cost", "Value"],
    ...lines.map((l) => [l.code, l.name, l.qty, cents(l.unitCost), lineValue(l)]),
    ["", "Total", lines.reduce((t, l) => t + l.qty, 0), null, orderTotal(lines)],
  ];
}

/** A confirmed order: ETA = placed date + the vendor's lead time. */
export function buildOrder(
  vendor: string,
  lines: Record<string, DraftLine>,
  placedDate: string,
  leadTimeWeeks: number,
  id: string,
): Order {
  return {
    id,
    vendor,
    placedDate,
    leadTimeWeeks,
    eta: addWeeks(placedDate, leadTimeWeeks),
    lines: Object.entries(lines).map(([key, l]) => ({ key, ...l })),
    status: "open",
  };
}

const isIso = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Reads saved orders safely: broken orders or lines are dropped. */
export function parseOrders(raw: unknown): Order[] {
  if (!Array.isArray(raw)) return [];
  const out: Order[] = [];
  for (const o of raw) {
    if (!o || typeof o !== "object") continue;
    const r = o as Record<string, unknown>;
    if (typeof r.id !== "string" || typeof r.vendor !== "string" || !isIso(r.placedDate) || !isIso(r.eta)) continue;
    if (typeof r.leadTimeWeeks !== "number" || !Array.isArray(r.lines)) continue;
    const lines = r.lines.filter(
      (l): l is OrderLine =>
        !!l &&
        typeof l === "object" &&
        typeof l.key === "string" &&
        typeof l.code === "string" &&
        typeof l.name === "string" &&
        typeof l.qty === "number" &&
        l.qty > 0 &&
        typeof l.unitCost === "number",
    );
    if (!lines.length) continue;
    out.push({
      id: r.id,
      vendor: r.vendor,
      placedDate: r.placedDate,
      leadTimeWeeks: r.leadTimeWeeks,
      eta: r.eta,
      lines,
      status: r.status === "received" ? "received" : "open",
      ...(r.status === "received" && isIso(r.receivedDate) ? { receivedDate: r.receivedDate } : {}),
    });
  }
  return out;
}
