"use client";

// The "My qty" and "Reason / note" boxes of one item, used both in the table
// row and in the item details panel. Both follow what is saved, so a change
// made in one place shows in the other.

import { useState } from "react";
import { splitRequest, type DemandLine } from "@/lib/store-demand";
import { setRequest } from "@/lib/store";

/** A typed qty as a whole number of units, 0 or more. */
const toQty = (text: string) => Math.max(0, Math.round(Number(text) || 0));
const num = (n: number) => Math.round(n).toLocaleString();

/** Text being typed, reset whenever the saved value changes elsewhere. */
function useDraft(saved: string): [string, (v: string) => void] {
  const [draft, setDraft] = useState(saved);
  const [seen, setSeen] = useState(saved);
  if (saved !== seen) {
    setSeen(saved);
    setDraft(saved);
  }
  return [draft, setDraft];
}

export function useRequestEditor(store: string, line: DemandLine, request?: { qty: number; note: string }) {
  const savedQty = request?.qty ?? 0;
  const savedNote = request?.note ?? "";
  const [qtyText, setQtyText] = useDraft(savedQty ? String(savedQty) : "");
  const [note, setNote] = useDraft(savedNote);
  const qty = toQty(qtyText);
  // Warehouse first: only what the warehouse can't cover goes to Commercial.
  const split = splitRequest(qty, line.suggested, line.warehouseStock);
  const over = split.over;
  const save = (nextQty: number, nextNote: string) => setRequest(store, line.code, nextQty, nextNote);

  const qtyInput = (
    <input
      type="number"
      min={0}
      step={1}
      value={qtyText}
      aria-label={`My qty for ${line.name}`}
      onChange={(e) => setQtyText(e.target.value)}
      onBlur={() => {
        // Show the number that is saved: 2.5 becomes 3, a negative number clears it.
        setQtyText(qty ? String(qty) : "");
        if (qty !== savedQty) save(qty, note);
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className={`w-24 rounded-md border px-2 py-1 text-right tabular-nums ${over !== null ? "border-red-400 text-red-800" : "border-zinc-300"}`}
    />
  );
  const overText = (
    <>
      {qty > 0 && line.warehouseStock !== null && (
        <span className="mt-0.5 block whitespace-nowrap text-xs text-zinc-500" title="The warehouse covers what it can; only the rest goes to Commercial">
          {split.toCommercial === 0 ? (
            <span className="font-medium text-emerald-700">Available in warehouse</span>
          ) : split.fromWarehouse > 0 ? (
            <>
              {num(split.fromWarehouse)} warehouse · <span className="font-medium text-violet-800">{num(split.toCommercial)} to Commercial</span>
            </>
          ) : (
            <span className="font-medium text-violet-800">All to Commercial</span>
          )}
        </span>
      )}
      {over !== null && <span className="mt-0.5 block text-xs text-red-700">+{num(over)} over</span>}
    </>
  );
  const noteInput = (
    <input
      value={note}
      placeholder={over !== null ? "Why more? (required)" : ""}
      aria-label={`Note for ${line.name}`}
      // Enabled as soon as a qty is typed, so Tab goes straight to the reason.
      disabled={qty <= 0}
      onChange={(e) => setNote(e.target.value)}
      onBlur={() => {
        if (qty > 0 && (qty !== savedQty || note !== savedNote)) save(qty, note);
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className={`w-full min-w-48 rounded-md border px-2 py-1 disabled:bg-zinc-50 ${over !== null && !note.trim() ? "border-red-400" : "border-zinc-300"}`}
    />
  );
  return { qty, over, split, qtyInput, overText, noteInput };
}
