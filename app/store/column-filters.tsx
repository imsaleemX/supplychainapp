"use client";

// Filter buttons on the store table's headers (Item, Vendor, Total stock).
// Each opens a small box; changes apply at once.

import { useEffect, useRef, useState } from "react";
import { LOW_COVER_WEEKS, type ColumnFilters, type StockPreset } from "@/lib/store-demand";

/** The ▾ button in a header and the box it opens. */
export function FilterButton({ label, active, children }: { label: string; active: boolean; children: React.ReactNode }) {
  const [at, setAt] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  // The table scrolls sideways, so the box is placed on the page under its
  // button, not inside the table. It always stays on screen without covering
  // its button: below the button if it fits, else above, else on the side with
  // more room, shortened to fit (its content then scrolls).
  const place = () => {
    const r = buttonRef.current!.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left, window.innerWidth - 296));
    const height = boxRef.current?.scrollHeight ?? 360;
    const roomBelow = window.innerHeight - 8 - (r.bottom + 4);
    const roomAbove = r.top - 4 - 8;
    if (height <= roomBelow || roomBelow >= roomAbove) return { left, top: r.bottom + 4, maxHeight: Math.max(120, roomBelow) };
    const maxHeight = Math.max(120, roomAbove);
    return { left, top: Math.max(8, r.top - 4 - Math.min(height, maxHeight)), maxHeight };
  };

  // Close on a click outside, on Esc, or when keyboard focus leaves the box
  // and its button. On scrolling or resizing (also when the table gets shorter
  // after filtering) the box follows its button.
  const isOpen = at !== null;
  useEffect(() => {
    if (!isOpen) return;
    const close = () => setAt(null);
    const follow = () => setAt(place());
    const inside = (t: EventTarget | null) => !!t && (!!boxRef.current?.contains(t as Node) || !!buttonRef.current?.contains(t as Node));
    const onDown = (e: MouseEvent) => {
      if (!inside(e.target)) close();
    };
    const onFocus = (e: FocusEvent) => {
      if (!inside(e.target)) close();
    };
    // Listened to first (capture) and stopped here, so Esc closes only this
    // box, not the item panel as well.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
      buttonRef.current?.focus();
    };
    // Measure the box once it is drawn, and move it on screen if needed.
    const frame = requestAnimationFrame(follow);
    const onScroll = (e: Event) => {
      if (!boxRef.current?.contains(e.target as Node)) follow();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("focusin", onFocus);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", follow);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("focusin", onFocus);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", follow);
    };
  }, [isOpen]);

  return (
    <>
      <button
        ref={buttonRef}
        onClick={() => {
          setAt(at ? null : place());
        }}
        aria-label={`Filter ${label}${active ? " (on)" : ""}`}
        aria-expanded={!!at}
        aria-haspopup="dialog"
        title={`Filter ${label}${active ? " (on)" : ""}`}
        className={`ml-1 rounded px-1 text-xs ${active ? "bg-violet-700 text-white" : "text-zinc-400 hover:bg-zinc-200 hover:text-zinc-800"}`}
      >
        ▾
      </button>
      {at && (
        <div
          ref={boxRef}
          role="dialog"
          aria-label={`Filter ${label}`}
          style={{ left: at.left, top: at.top, maxHeight: at.maxHeight }}
          className="fixed z-40 w-72 overflow-y-auto rounded-lg border border-zinc-200 bg-white p-3 text-left text-sm font-normal normal-case text-zinc-700 shadow-lg"
        >
          {children}
        </div>
      )}
    </>
  );
}

type SetFilters = (f: Partial<ColumnFilters>) => void;

export function ItemFilter({ value, set }: { value: string; set: SetFilters }) {
  return (
    <label className="block text-xs text-zinc-500">
      Item name, code or collection contains
      <input
        autoFocus
        value={value}
        onChange={(e) => set({ item: e.target.value })}
        placeholder="e.g. mug"
        className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm text-zinc-900"
      />
      {value && (
        <button onClick={() => set({ item: "" })} className="mt-2 text-violet-700 hover:underline">
          Clear
        </button>
      )}
    </label>
  );
}

export function VendorFilter({ vendors, chosen, set }: { vendors: { name: string; count: number }[]; chosen: string[] | null; set: SetFilters }) {
  const [find, setFind] = useState("");
  const picked = new Set(chosen ?? vendors.map((v) => v.name));
  const q = find.trim().toLowerCase();
  const shown = q ? vendors.filter((v) => v.name.toLowerCase().includes(q)) : vendors;
  const toggle = (name: string) => {
    const next = new Set(picked);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    // Every vendor ticked is the same as no filter.
    set({ vendors: next.size === vendors.length ? null : [...next] });
  };
  return (
    <div>
      <input
        autoFocus
        value={find}
        onChange={(e) => setFind(e.target.value)}
        placeholder="Find a vendor"
        aria-label="Find a vendor"
        className="w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm"
      />
      <div className="mt-2 flex gap-3 text-xs">
        <button onClick={() => set({ vendors: null })} className="text-violet-700 hover:underline">
          Select all
        </button>
        <button onClick={() => set({ vendors: [] })} className="text-violet-700 hover:underline">
          Clear
        </button>
        <span className="ml-auto text-zinc-400">
          {picked.size} of {vendors.length}
        </span>
      </div>
      <ul className="mt-2 max-h-64 overflow-y-auto">
        {shown.map((v) => (
          <li key={v.name}>
            <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 hover:bg-zinc-50">
              <input type="checkbox" checked={picked.has(v.name)} onChange={() => toggle(v.name)} />
              <span className="flex-1 truncate" title={v.name}>
                {v.name || "(no vendor)"}
              </span>
              <span className="text-xs text-zinc-400">{v.count}</span>
            </label>
          </li>
        ))}
        {!shown.length && <li className="px-1 py-1 text-xs text-zinc-400">No vendor matches.</li>}
      </ul>
    </div>
  );
}

const PRESETS: { value: StockPreset; label: string }[] = [
  { value: "all", label: "All" },
  { value: "in", label: "In stock" },
  { value: "out", label: "Out of stock" },
  { value: "low", label: `Under ${LOW_COVER_WEEKS} weeks cover` },
];

export function StockFilter({ f, set }: { f: ColumnFilters; set: SetFilters }) {
  // Empty box = no limit; otherwise a whole number of units, 0 or more.
  const toLimit = (text: string) => (text.trim() === "" ? null : Math.max(0, Math.round(Number(text) || 0)));
  return (
    <div>
      <fieldset>
        <legend className="text-xs text-zinc-500">Total stock</legend>
        {PRESETS.map((p) => (
          <label key={p.value} className="mt-1 flex cursor-pointer items-center gap-2">
            <input type="radio" name="stock-preset" checked={f.stock === p.value} onChange={() => set({ stock: p.value })} />
            {p.label}
          </label>
        ))}
      </fieldset>
      <div className="mt-3 flex items-end gap-2 text-xs text-zinc-500">
        <label className="flex-1">
          Min units
          <input
            type="number"
            min={0}
            value={f.stockMin ?? ""}
            onChange={(e) => set({ stockMin: toLimit(e.target.value) })}
            className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1 text-sm text-zinc-900"
          />
        </label>
        <label className="flex-1">
          Max units
          <input
            type="number"
            min={0}
            value={f.stockMax ?? ""}
            onChange={(e) => set({ stockMax: toLimit(e.target.value) })}
            className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1 text-sm text-zinc-900"
          />
        </label>
      </div>
      {f.stockMin !== null && f.stockMax !== null && f.stockMin > f.stockMax && (
        <p className="mt-2 text-xs text-red-700">Min is above max, so no item can match.</p>
      )}
      {(f.stock !== "all" || f.stockMin !== null || f.stockMax !== null) && (
        <button onClick={() => set({ stock: "all", stockMin: null, stockMax: null })} className="mt-2 text-xs text-violet-700 hover:underline">
          Clear
        </button>
      )}
    </div>
  );
}
