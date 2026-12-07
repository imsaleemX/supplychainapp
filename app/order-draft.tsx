"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  addWeeks,
  buildOrder,
  lineValue,
  orderFileName,
  orderSheetRows,
  orderTotal,
  parseQty,
  prefillLines,
  type Order,
} from "@/lib/orders";
import { addToDraft, confirmOrder, removeFromDraft, updateDraftQty, useDrafts } from "@/lib/store";
import type { RankedItem, VendorSummary } from "@/lib/vendors";
import { buildXlsx } from "@/lib/xlsx";
import { shortDate } from "./item-panel";

const num = (n: number) => Math.round(n).toLocaleString("en-US");
const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const isoDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return shortDate(new Date(Date.UTC(y, m - 1, d)));
};

/**
 * Draft order for one vendor (issue #7): edit quantities, remove or add lines,
 * export to Excel, and confirm it as On order.
 */
export default function OrderDraft({
  v,
  ranked,
  today,
  onClose,
}: {
  v: VendorSummary;
  ranked: RankedItem[];
  /** Today's date (YYYY-MM-DD), taken when the draft was opened. */
  today: string;
  onClose: () => void;
}) {
  const drafts = useDrafts();
  const lines = useMemo(() => drafts[v.name] ?? {}, [drafts, v.name]);
  const entries = Object.entries(lines);
  const [qtyText, setQtyText] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [confirmed, setConfirmed] = useState<Order | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Esc closes; focus starts on the close button; the page behind does not scroll.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => {
    closeRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const suggested = useMemo(() => prefillLines(ranked), [ranked]);
  const missingSuggested = Object.entries(suggested).filter(([key]) => !lines[key]);

  const invalid = entries.some(([key]) => key in qtyText && parseQty(qtyText[key]) === null);
  const total = orderTotal(entries.map(([, l]) => l));
  const units = entries.reduce((t, [, l]) => t + l.qty, 0);
  const eta = addWeeks(today, v.leadTimeWeeks);

  // Items of this vendor that can be added (not in the draft yet), matching the search.
  const q = search.trim().toLowerCase();
  const addable = q
    ? ranked
        .filter((r) => !lines[r.key] && (r.item.name.toLowerCase().includes(q) || r.item.code.toLowerCase().includes(q)))
        .slice(0, 8)
    : [];

  function setQty(key: string, text: string) {
    setQtyText((t) => ({ ...t, [key]: text }));
    const n = parseQty(text);
    if (n !== null) updateDraftQty(v.name, key, n);
  }

  // Forget what was typed for a line when it is removed or added again, so the
  // box always shows the quantity that is really in the draft.
  function forgetTyped(key: string) {
    setQtyText((t) => {
      if (!(key in t)) return t;
      const next = { ...t };
      delete next[key];
      return next;
    });
  }

  function addItem(r: RankedItem) {
    forgetTyped(r.key);
    addToDraft(v.name, r.key, {
      code: r.item.code,
      name: r.item.name,
      qty: Math.max(1, r.plan.suggestedQty),
      unitCost: r.item.unitCost,
    });
    setSearch("");
  }

  function exportExcel() {
    const file = buildXlsx(orderSheetRows(entries.map(([, l]) => l)), v.name, {
      columnWidths: [18, 60, 10, 12, 14],
      moneyColumns: [3, 4],
    });
    const blob = new Blob([file as BlobPart], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = orderFileName(v.name, today);
    a.click();
    // Give slow browsers plenty of time to start the download before releasing it.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  function confirm() {
    const order = buildOrder(v.name, lines, today, v.leadTimeWeeks, `${v.name}|${today}|${Date.now()}`);
    confirmOrder(order);
    setConfirmed(order);
  }

  return (
    <>
      <div className="fixed inset-0 z-20 bg-zinc-900/30" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Draft order for ${v.name}`}
        className="fixed inset-x-0 top-8 z-30 mx-auto flex max-h-[calc(100vh-4rem)] w-[min(960px,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200 p-5">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-widest text-violet-700">
              {confirmed ? "Order confirmed" : "Draft order"}
            </p>
            <h2 className="truncate text-lg font-semibold text-zinc-900">{v.name}</h2>
            <p className="text-sm text-zinc-500">
              {v.country ?? "Country not set"} · lead time {v.leadTimeWeeks} wks
              {!confirmed && <> · ETA if confirmed today: {isoDate(eta)}</>}
            </p>
          </div>
          <button ref={closeRef} onClick={onClose} aria-label="Close" title="Close (Esc)" className="rounded-md px-2 py-1 text-zinc-500 hover:bg-zinc-100">
            ✕
          </button>
        </div>

        {confirmed ? (
          <div className="p-6 text-sm text-zinc-700">
            <p className="text-base font-semibold text-emerald-700">✓ Saved as On order</p>
            <p className="mt-2">
              {confirmed.lines.length} lines · {num(confirmed.lines.reduce((t, l) => t + l.qty, 0))} units ·{" "}
              {money(orderTotal(confirmed.lines))} at cost
            </p>
            <p className="mt-1">
              Placed {isoDate(confirmed.placedDate)} · expected in the warehouse{" "}
              <span className="font-semibold">{isoDate(confirmed.eta)}</span>
            </p>
            <p className="mt-4 rounded-md bg-zinc-50 px-3 py-2 text-zinc-600">
              These quantities now count as stock that is coming, until you mark the order received on the{" "}
              <Link href="/orders" className="font-medium text-violet-700 hover:underline">
                Open orders
              </Link>{" "}
              page.
            </p>
            <button onClick={onClose} className="mt-5 rounded-md bg-violet-700 px-4 py-2 font-medium text-white hover:bg-violet-800">
              Done
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 px-5 py-3">
              <div className="relative min-w-64 flex-1">
                <input
                  placeholder="Add an item: search name or code"
                  aria-label="Add an item"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    // Esc in a filled search box clears it instead of closing the draft.
                    if (e.key === "Escape" && search) {
                      e.stopPropagation();
                      setSearch("");
                    }
                  }}
                  className="w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm"
                />
                {addable.length > 0 && (
                  <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-72 overflow-y-auto rounded-md border border-zinc-200 bg-white shadow-lg">
                    {addable.map((r) => (
                      <li key={r.key}>
                        <button onClick={() => addItem(r)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-violet-50">
                          <span className="min-w-0">
                            <span className="block truncate text-zinc-900">{r.item.name}</span>
                            <span className="font-mono text-xs text-zinc-400">{r.item.code}</span>
                          </span>
                          <span className="shrink-0 text-xs text-zinc-500">
                            {r.plan.suggestedQty > 0 ? `suggested ${num(r.plan.suggestedQty)}` : "add 1"}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {q && addable.length === 0 && (
                  <p className="absolute inset-x-0 top-full z-10 mt-1 rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-500 shadow-lg">
                    No other items match.
                  </p>
                )}
              </div>
              {missingSuggested.length > 0 && (
                <button
                  onClick={() => {
                    for (const [key, l] of missingSuggested) {
                      forgetTyped(key);
                      addToDraft(v.name, key, l);
                    }
                  }}
                  className="rounded-md border border-violet-300 px-3 py-1.5 text-sm text-violet-700 hover:bg-violet-50"
                >
                  Add all suggested ({missingSuggested.length})
                </button>
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {entries.length === 0 ? (
                <p className="p-8 text-center text-sm text-zinc-500">
                  This draft is empty. Search above to add items
                  {missingSuggested.length > 0 && <>, or use &ldquo;Add all suggested&rdquo;</>}.
                </p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-zinc-50 text-left text-xs text-zinc-500">
                    <tr>
                      <th className="px-4 py-2 font-medium">Item code</th>
                      <th className="px-4 py-2 font-medium">Item</th>
                      <th className="px-4 py-2 text-right font-medium">Qty</th>
                      <th className="px-4 py-2 text-right font-medium">Unit cost</th>
                      <th className="px-4 py-2 text-right font-medium">Value</th>
                      <th className="w-10 px-2 py-2" aria-label="Remove" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {entries.map(([key, l]) => {
                      const text = qtyText[key] ?? String(l.qty);
                      const bad = parseQty(text) === null;
                      const suggestion = ranked.find((r) => r.key === key)?.plan.suggestedQty;
                      return (
                        <tr key={key}>
                          <td className="px-4 py-2 font-mono text-xs text-zinc-500">{l.code || "–"}</td>
                          <td className="max-w-96 px-4 py-2">
                            <div className="truncate text-zinc-900" title={l.name}>{l.name}</div>
                            {suggestion !== undefined && suggestion > 0 && suggestion !== l.qty && (
                              <div className="text-xs text-zinc-400">suggested {num(suggestion)}</div>
                            )}
                          </td>
                          <td className="px-4 py-2 text-right">
                            <input
                              inputMode="numeric"
                              aria-label={`Quantity for ${l.name}`}
                              aria-invalid={bad}
                              value={text}
                              onChange={(e) => setQty(key, e.target.value)}
                              className={`w-24 rounded-md border px-2 py-1 text-right tabular-nums ${bad ? "border-red-400 bg-red-50" : "border-zinc-300"}`}
                            />
                          </td>
                          <td className="px-4 py-2 text-right tabular-nums">{money(l.unitCost)}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{bad ? "–" : money(lineValue(l))}</td>
                          <td className="px-2 py-2 text-center">
                            <button
                              onClick={() => {
                                forgetTyped(key);
                                removeFromDraft(v.name, key);
                              }}
                              aria-label={`Remove ${l.name}`}
                              title="Remove"
                              className="rounded px-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-red-700"
                            >
                              ✕
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t border-zinc-200 bg-zinc-50 px-5 py-3">
              <div className="text-sm text-zinc-700">
                {entries.length} lines · {num(units)} units · Total at cost{" "}
                <span className="text-base font-bold tabular-nums text-zinc-900">{money(total)}</span>
              </div>
              {invalid && <span className="text-sm text-red-700">Fix the quantities in red (whole numbers above 0).</span>}
              <div className="ml-auto flex gap-2">
                <button
                  onClick={exportExcel}
                  disabled={!entries.length || invalid}
                  className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Export Excel
                </button>
                <button
                  onClick={confirm}
                  disabled={!entries.length || invalid}
                  className="rounded-md bg-violet-700 px-4 py-2 text-sm font-medium text-white hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Confirm order
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}
