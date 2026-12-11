"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import { resolveDataDate } from "@/lib/settings";
import { clearUpload, isBuiltInData, sharedEnabled, SAMPLE_LABEL, uploadExcel, useData, useOrders, useSettings } from "@/lib/store";
import {
  isListView,
  LIST_VIEWS,
  listFor,
  openOrdersFor,
  rankItems,
  summariseVendors,
  type Health,
  type ListView,
  type VendorSummary,
} from "@/lib/vendors";
import ItemList from "./item-list";
import VendorPage from "./vendor-page";

const compact = (n: number) =>
  n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });

const DOT: Record<Health, string> = {
  urgent: "bg-red-600",
  soon: "bg-amber-500",
  ok: "bg-zinc-300",
};

const healthLabel = (h: Health, soonWeeks: number) =>
  h === "urgent"
    ? "Has items past their last order date"
    : h === "soon"
      ? `Has items to order within ${soonWeeks} weeks`
      : "Nothing to order soon";

export default function ManagerHome() {
  const data = useData();
  const settings = useSettings();
  const [search, setSearch] = useState("");
  // The picked vendor lives in the address (?vendor=…), so a refresh or the
  // Back button keeps it. Changing it does not reload the page.
  const params = useSearchParams();
  const selected = params.get("vendor");
  // The list behind a dashboard number (?view=out-of-stock …), also in the address.
  const viewParam = params.get("view");
  const view: ListView | null = isListView(viewParam) ? viewParam : null;

  function setAddress(change: (p: URLSearchParams) => void, push = true) {
    const p = new URLSearchParams(window.location.search);
    change(p);
    const query = p.toString();
    const url = query ? `?${query}` : window.location.pathname;
    if (push) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  }

  // Opening a list adds one step to the browser history; closing it with ✕ or
  // Esc steps back again, so the Back button isn't left with a duplicate step.
  // A list opened from a link or a refresh has no step of ours to undo.
  const openedByClick = useRef(false);
  const openView = (v: ListView) => {
    openedByClick.current = true;
    setAddress((p) => p.set("view", v));
  };
  const closeView = useCallback(() => {
    if (openedByClick.current) {
      openedByClick.current = false;
      window.history.back();
    } else {
      setAddress((p) => p.delete("view"), false);
    }
  }, []);

  function selectVendor(name: string) {
    // Clicking the vendor already in the address adds no extra Back step.
    const p = new URLSearchParams(window.location.search);
    if (p.has("view")) {
      // Leaving a list for a vendor: replace the list's step, so Back returns to where the list was opened.
      openedByClick.current = false;
      window.history.replaceState(null, "", `?vendor=${encodeURIComponent(name)}`);
    } else if (p.get("vendor") !== name) {
      window.history.pushState(null, "", `?vendor=${encodeURIComponent(name)}`);
    }
    // On a phone the vendor page sits below the list: bring it into view.
    if (window.innerWidth < 768) {
      requestAnimationFrame(() => document.getElementById("vendor-panel")?.scrollIntoView({ behavior: "smooth" }));
    }
  }

  const dataDate = data.status === "ready" ? resolveDataDate(settings, data.meta.uploadDate) : null;

  // Confirmed orders that are not received yet count as stock already coming.
  const orders = useOrders();
  const onOrder = useMemo(
    () => (data.status === "ready" ? openOrdersFor(data.items, orders).onOrder : new Map()),
    [data, orders],
  );

  const summary = useMemo(
    () => (data.status === "ready" && dataDate ? summariseVendors(data.items, settings, dataDate, onOrder) : null),
    [data, settings, dataDate, onOrder],
  );

  // Every item, ranked, for the lists behind the dashboard numbers.
  const allRanked = useMemo(
    () => summary?.vendors.flatMap((v) => rankItems(v.items, settings.orderCoverWeeks)) ?? [],
    [summary, settings.orderCoverWeeks],
  );
  const listRows = useMemo(() => (view ? listFor(view, allRanked) : []), [view, allRanked]);

  const q = search.trim().toLowerCase();
  const vendors = summary?.vendors.filter((v) => !q || v.name.toLowerCase().includes(q)) ?? [];
  // Show the picked vendor if the search still shows it; otherwise the most
  // urgent vendor in the (searched) list, so the panel never shows a hidden vendor.
  const current = vendors.find((v) => v.name === selected) ?? vendors[0] ?? null;

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-violet-700">Supply Chain Manager</p>
          <h1 className="mt-1 text-2xl font-bold text-zinc-900">Never run out of what sells</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {data.status === "loading" && "Loading…"}
            {data.status === "empty" && "No data loaded yet"}
            {data.status === "ready" && (
              <>
                Data as of <span className="font-medium text-zinc-700">{formatDate(dataDate)}</span> ·{" "}
                {data.meta.label}
              </>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="cursor-pointer rounded-md bg-violet-700 px-4 py-2 text-sm font-medium text-white hover:bg-violet-800">
            Upload Excel
            <input
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void uploadExcel(file);
              }}
            />
          </label>
          {data.status === "ready" && !isBuiltInData(data.meta.label) && !sharedEnabled && (
            <button
              onClick={clearUpload}
              className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-100"
            >
              Clear upload
            </button>
          )}
        </div>
      </header>

      {data.status === "ready" && data.meta.label === SAMPLE_LABEL && (
        <p className="mt-4 rounded-md border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          You are looking at <span className="font-semibold">made-up sample data</span> (vendors and items called
          &ldquo;Demo&rdquo;). Click <span className="font-semibold">Upload Excel</span> to see your own. Your file stays in
          this browser.
        </p>
      )}

      {data.status !== "loading" && data.error && (
        <p className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{data.error}</p>
      )}

      {data.status === "empty" && (
        <div className="mt-10 rounded-lg border border-dashed border-zinc-300 bg-white p-10 text-center text-zinc-600">
          <p className="font-medium text-zinc-900">Upload your sales & stock Excel to start.</p>
          <p className="mt-2 text-sm">
            Needed columns: Item, Vendor, Qty&apos;23–&apos;26, Sales&apos;26, STK Qty, Unit Cost, Stock Value,
            Average Sales Cost 90 Days.
          </p>
        </div>
      )}

      {summary && (
        <>
          {/* KPI tiles */}
          <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Tile label="Sales at risk" value={compact(summary.totals.salesAtRisk)} sub="lost while out of stock, even if we order today" tone="text-red-700" onClick={() => openView("sales-at-risk")} />
            <Tile label="Out of stock" value={summary.totals.outOfStock.toLocaleString()} sub="items with no stock that are still selling" tone="text-red-700" onClick={() => openView("out-of-stock")} />
            <Tile label="Order now" value={summary.totals.orderNow.toLocaleString()} sub="items past their last order date" tone="text-amber-700" onClick={() => openView("order-now")} />
            <Tile label="Suggested order value" value={compact(summary.totals.orderValue)} sub="at cost, for the Order now items" onClick={() => openView("order-value")} />
            <Tile
              label="Open to buy"
              value={compact(summary.totals.otbCost)}
              sub={`at cost, next ${settings.otbWeeks} wks of sales + ${settings.safetyWeeks} wks stock`}
              tone="text-violet-700"
              onClick={() => openView("otb")}
            />
            <Tile
              label={`${settings.markdownPct}% markdown`}
              value={`${Math.round(summary.totals.markdownQty).toLocaleString("en-US")} units`}
              sub={`excess stock to clear · markdown ${compact(summary.totals.markdownCost)}`}
              tone="text-sky-700"
              onClick={() => openView("markdown")}
            />
          </section>

          <div className="mt-6 grid gap-6 md:grid-cols-[320px_1fr]">
            {/* Vendor list */}
            <aside className="h-fit rounded-lg border border-zinc-200 bg-white">
              <div className="border-b border-zinc-200 p-3">
                <h2 className="text-sm font-semibold text-zinc-900">Vendors</h2>
                <input
                  placeholder="Search vendor"
                  aria-label="Search vendor"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="mt-2 w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm"
                />
              </div>
              <ul className="max-h-[70vh] divide-y divide-zinc-100 overflow-y-auto">
                {vendors.map((v) => (
                  <li key={v.name}>
                    <button
                      onClick={() => selectVendor(v.name)}
                      aria-current={current?.name === v.name}
                      className={`flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-zinc-50 ${
                        current?.name === v.name ? "bg-violet-50" : ""
                      }`}
                    >
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[v.health]}`} title={healthLabel(v.health, settings.orderCoverWeeks)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-zinc-800" title={v.name}>{v.name}</span>
                        {v.salesAtRisk > 0 && (
                          <span className="block text-xs text-zinc-500">{compact(v.salesAtRisk)} sales at risk</span>
                        )}
                      </span>
                      <VendorBadge v={v} />
                    </button>
                  </li>
                ))}
              </ul>
              {vendors.length === 0 && <p className="p-4 text-sm text-zinc-500">No vendors match.</p>}
              <p className="flex flex-wrap gap-3 border-t border-zinc-200 px-3 py-2 text-xs text-zinc-500">
                <Legend health="urgent" text="order now" />
                <Legend health="soon" text={`within ${settings.orderCoverWeeks} wks`} />
                <Legend health="ok" text="ok" />
              </p>
            </aside>

            {/* Selected vendor: its items ranked by urgency */}
            {current && dataDate && (
              <VendorPage key={current.name} v={current} okAfterWeeks={settings.orderCoverWeeks} dataDate={dataDate} />
            )}
          </div>
        </>
      )}
      {view && dataDate && summary && (
        <ItemList
          title={LIST_VIEWS[view].title}
          explain={LIST_VIEWS[view].explain}
          metric={LIST_VIEWS[view].metric}
          rows={listRows}
          dataDate={dataDate}
          onClose={closeView}
          onVendor={selectVendor}
        />
      )}
    </main>
  );
}

function VendorBadge({ v }: { v: VendorSummary }) {
  if (v.urgent > 0)
    return <span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">{v.urgent} urgent</span>;
  if (v.soon > 0)
    return <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">{v.soon} soon</span>;
  return <span className="shrink-0 text-xs text-zinc-400">ok</span>;
}

function Legend({ health, text }: { health: Health; text: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className={`h-2 w-2 rounded-full ${DOT[health]}`} /> {text}
    </span>
  );
}

function Tile(props: { label: string; value: string; sub: string; tone?: string; onClick: () => void }) {
  return (
    <button
      onClick={props.onClick}
      className="group rounded-lg border border-zinc-200 bg-white p-4 text-left transition hover:border-violet-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-violet-600"
    >
      <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-zinc-500">
        {props.label}
        <span className="normal-case tracking-normal text-violet-700 opacity-0 transition group-hover:opacity-100">View list →</span>
      </div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${props.tone ?? "text-zinc-900"}`}>{props.value}</div>
      <div className="mt-1 text-xs text-zinc-500">{props.sub}</div>
    </button>
  );
}

/** "2026-12-07" → "07 Dec 2026" without touching the current time. */
function formatDate(iso: string | null) {
  if (!iso) return "–";
  const [y, m, d] = iso.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${String(d).padStart(2, "0")} ${months[m - 1]} ${y}`;
}
