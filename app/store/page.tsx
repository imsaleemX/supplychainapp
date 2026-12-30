"use client";

// Store manager view (issue #39): a store sees its items with its own
// (estimated) sales, sales across all stores and warehouse stock, gets a
// suggested qty, and enters the qty it wants. Requests above the suggestion
// are highlighted. Quantities only: no costs or values.
// Requests are kept in this browser, or in the shared database when it is on.
// A store login only sees and changes its own store.

import { useMemo, useRef, useState } from "react";
import { isoToDate, resolveDataDate } from "@/lib/settings";
import {
  filterLines,
  filtersOn,
  firstDir,
  LOW_COVER_WEEKS,
  NO_FILTERS,
  OVER_LIMIT,
  sortLines,
  splitRequest,
  storeLines,
  type ColumnFilters,
  type DemandLine,
  type SortDir,
  type SortKey,
} from "@/lib/store-demand";
import { seasonFactors } from "@/lib/seasons";
import { storeShares, warehouseShare } from "@/lib/stores";
import {
  chooseStore,
  removeRequests,
  sharedEnabled,
  submitDemand,
  useChosenStore,
  useData,
  useDemand,
  useSettings,
} from "@/lib/store";
import { FilterButton, ItemFilter, StockFilter, VendorFilter } from "./column-filters";
import { useSession } from "../app-shell";
import ItemDetails from "./item-details";
import { useRequestEditor } from "./request-editor";

const PAGE = 100;
const num = (n: number) => Math.round(n).toLocaleString();
/** Weeks of cover: "–" when nothing sold, one decimal under 10, capped at 999+. */
const wks = (n: number | null) => (n === null ? "–" : n > 999 ? "999+" : n < 10 ? n.toFixed(1) : num(n));
/** Low cover (under LOW_COVER_WEEKS) is shown in red, the same limit as the stock filter. */
const coverTone = (n: number | null) => (n !== null && n < LOW_COVER_WEEKS ? "font-medium text-red-700" : "text-zinc-600");
/** Averages under 10 keep one decimal (0.4 a month is not 0). */
const avg = (n: number) => (n > 0 && n < 10 ? n.toFixed(1) : num(n));

export default function StorePage() {
  const data = useData({ allBrands: true });
  const settings = useSettings();
  const demand = useDemand();
  const session = useSession();
  // A store login is locked to its own store (the server checks this too).
  const ownStore = session.status === "signed-in" && session.user.role === "store" ? session.user.storeCode : null;
  const chosenCode = useChosenStore();
  const storeCode = ownStore ?? chosenCode;
  const [windowWeeks, setWindowWeeks] = useState(13);
  const [search, setSearch] = useState("");
  const [brand, setBrand] = useState("");
  const [show, setShow] = useState<"all" | "suggested" | "requested" | "over">("all");
  const [limit, setLimit] = useState(PAGE);
  const [submitError, setSubmitError] = useState(false);
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [filters, setFilters] = useState<ColumnFilters>(NO_FILTERS);
  const submitRef = useRef<HTMLButtonElement>(null);
  // `requested` is the store's qty per item when "My qty" was clicked: rows
  // keep their place while qtys are typed, until a header is clicked again.
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir; requested: Record<string, number> }>({
    key: "suggested",
    dir: "desc",
    requested: {},
  });

  const ready = data.status === "ready" ? data : null;
  // Everything the page shows, worked out once per data, store and window.
  const { stores, store, shares, lines, dataDate } = useMemo(() => {
    const dataIso = ready ? resolveDataDate(settings, ready.meta.uploadDate) : null;
    const date = dataIso ? isoToDate(dataIso) : null;
    const list = [...(ready ? ready.stores : [])].sort((a, b) => (b.sales26 ?? 0) - (a.sales26 ?? 0) || a.name.localeCompare(b.name));
    const chosen = list.find((s) => s.code === storeCode) ?? null;
    const brandShares = ready?.storeBrandQty && chosen ? storeShares(ready.storeBrandQty, chosen.code) : {};
    return {
      stores: list,
      store: chosen,
      shares: brandShares,
      lines:
        ready && date && chosen
          ? storeLines(
              ready.items,
              brandShares,
              date,
              windowWeeks,
              ready.whShare !== undefined ? ready.whShare : warehouseShare(list),
              settings.growthPct / 100,
              seasonFactors(ready.brandMonths, settings.holyDates, date),
            )
          : [],
      dataDate: date,
    };
  }, [ready, settings, storeCode, windowWeeks]);
  // Sorted once per list and sort choice, not on every key typed in the search box.
  const sorted = useMemo(() => sortLines(lines, sort.key, sort.dir, sort.requested), [lines, sort]);
  // The store's vendors A→Z with their number of items, for the Vendor filter.
  const vendors = useMemo(() => {
    const count = new Map<string, number>();
    for (const l of lines) count.set(l.vendor, (count.get(l.vendor) ?? 0) + 1);
    return [...count].map(([name, n]) => ({ name, count: n })).sort((a, b) => a.name.localeCompare(b.name));
  }, [lines]);
  const mine = store ? demand[store.code] : undefined;
  const requests = mine?.requests ?? {};

  if (data.status === "loading") return <Page>Loading…</Page>;
  if (!ready) {
    return <Page>{ownStore ? "No data loaded yet. The commercial team uploads the file first." : "No data loaded yet. Upload the Excel file on the Vendors page first."}</Page>;
  }
  if (ownStore && !store) {
    return <Page>Your store ({ownStore}) is not in the uploaded file. Ask the commercial team to check your store code.</Page>;
  }
  if (!stores.length) {
    return (
      <Page>
        No store list in the saved data (the &quot;Unitwise Sales Contri%&quot; sheet). If you uploaded the multi-brand export before the store view was
        added, upload it again on the Vendors page. Otherwise, upload the multi-brand export.
      </Page>
    );
  }

  const brands = Object.keys(shares).sort();
  const q = search.trim().toLowerCase();
  const visible = filterLines(sorted, filters).filter((l) => {
    if (brand && l.brand !== brand) return false;
    if (q && !`${l.name} ${l.code} ${l.collection} ${l.vendor}`.toLowerCase().includes(q)) return false;
    const r = requests[l.code]?.qty ?? 0;
    if (show === "suggested" && l.suggested <= 0) return false;
    if (show === "requested" && r <= 0) return false;
    if (show === "over" && splitRequest(r, l.suggested, l.warehouseStock).over === null) return false;
    return true;
  });
  // Click a header to sort by it; click it again to reverse.
  const sortBy = (key: SortKey) => {
    const requested = key === "requested" ? Object.fromEntries(Object.entries(requests).map(([code, r]) => [code, r.qty])) : {};
    setSort((cur) => ({ key, dir: cur.key === key ? (cur.dir === "asc" ? "desc" : "asc") : firstDir(key), requested }));
    setLimit(PAGE);
  };
  const th = (key: SortKey, label: React.ReactNode, opts: { right?: boolean; title?: string; filter?: React.ReactNode } = {}) => (
    <SortHeader
      key={key}
      label={label}
      active={sort.key === key}
      dir={sort.dir}
      right={opts.right}
      title={opts.title}
      filter={opts.filter}
      onClick={() => sortBy(key)}
    />
  );
  const setFilter = (f: Partial<ColumnFilters>) => {
    setFilters((cur) => ({ ...cur, ...f }));
    setLimit(PAGE);
  };
  // A tile shows its items in the table; clicking it again shows all items.
  const pickShow = (v: typeof show) => {
    setShow((cur) => (cur === v ? "all" : v));
    setLimit(PAGE);
  };
  // Filters from the item panel (vendor, brand, stock): close it and filter.
  const filterFromPanel = (f: Partial<ColumnFilters> & { brand?: string }) => {
    const { brand: b, ...rest } = f;
    if (b !== undefined) setBrand(b);
    setFilter(rest);
    setOpenCode(null);
  };
  const on = filtersOn(filters);
  const anyFilter = on.item || on.vendor || on.stock;

  const totals = lines.reduce(
    (t, l) => {
      const r = requests[l.code]?.qty ?? 0;
      const x = splitRequest(r, l.suggested, l.warehouseStock);
      return {
        suggested: t.suggested + l.suggested,
        requested: t.requested + r,
        // Warehouse first: only the part the warehouse can't cover goes to Commercial.
        fromWarehouse: t.fromWarehouse + x.fromWarehouse,
        toCommercial: t.toCommercial + x.toCommercial,
        lines: t.lines + (x.toCommercial > 0 ? 1 : 0),
        over: t.over + (x.over !== null ? 1 : 0),
        overUnits: t.overUnits + (x.over ?? 0),
      };
    },
    { suggested: 0, requested: 0, fromWarehouse: 0, toCommercial: 0, lines: 0, over: 0, overUnits: 0 },
  );
  // Requests for items no longer listed (for example after a new upload): not
  // counted above, so the store must remove them before submitting.
  const listed = new Set(lines.map((l) => l.code));
  const unlisted = Object.keys(requests).filter((code) => !listed.has(code));
  const openLine = openCode ? (lines.find((l) => l.code === openCode) ?? null) : null;
  // The open item left the list (another store, a new upload): forget it, so
  // the panel does not reopen by itself when the item comes back.
  if (openCode && !openLine) setOpenCode(null);
  const closePanel = () => setOpenCode(null);
  const overWithoutNote = lines.filter(
    (l) => splitRequest(requests[l.code]?.qty ?? 0, l.suggested, l.warehouseStock).over !== null && !requests[l.code]?.note.trim(),
  ).length;
  const noWarehouseSplit = lines.length > 0 && lines[0].warehouseStock === null;

  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-violet-700">Store manager</p>
          <h1 className="mt-1 text-2xl font-bold text-zinc-900">Store demand</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Data as of <span className="font-medium text-zinc-700">{dataDate?.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span> ·{" "}
            {ready.meta.label}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1 text-zinc-600">
            Store
            <select
              value={store?.code ?? ""}
              onChange={(e) => {
                chooseStore(e.target.value);
                setOpenCode(null);
                setFilters(NO_FILTERS);
                setBrand("");
                setLimit(PAGE);
              }}
              disabled={ownStore !== null}
              className={`w-80 rounded-md border px-2 py-1.5 ${store ? "border-violet-400 bg-violet-50 text-violet-900" : "border-zinc-300"}`}
            >
              <option value="">Choose your store</option>
              {stores.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} · {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-zinc-600">
            Order for (weeks)
            <input
              type="number"
              min={1}
              max={52}
              value={windowWeeks}
              onChange={(e) => setWindowWeeks(Math.min(52, Math.max(1, Math.round(Number(e.target.value) || 1))))}
              className="w-24 rounded-md border border-zinc-300 px-2 py-1.5"
            />
          </label>
        </div>
      </header>

      {!store ? (
        <p className="mt-8 text-sm text-zinc-600">Choose your store to see its items and enter the quantities you want.</p>
      ) : !lines.length ? (
        <p className="mt-8 text-sm text-zinc-600">
          No brand sales found for this store in 2026 (it is not in the &quot;Monthly Unit brand wise Sales&quot; sheet), so there is nothing to
          suggest.
        </p>
      ) : (
        <>
          <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile
              label="Suggested for you"
              value={num(totals.suggested)}
              sub={`units for the next ${windowWeeks} weeks`}
              active={show === "suggested"}
              hint="Show only items with a suggestion"
              onClick={() => {
                pickShow("suggested");
                setSort({ key: "suggested", dir: "desc", requested: {} });
              }}
            />
            <Tile
              label="To Commercial"
              value={num(totals.toCommercial)}
              sub={`units on ${num(totals.lines)} items · ${num(totals.fromWarehouse)} of your ${num(totals.requested)} from the warehouse`}
              active={show === "requested"}
              hint="Show only your requests"
              onClick={() => pickShow("requested")}
            />
            <Tile
              label="Above suggestion"
              value={num(totals.over)}
              sub={`items · ${num(totals.overUnits)} extra units`}
              tone={totals.over ? "text-red-700" : undefined}
              active={show === "over"}
              hint="Show only requests above the suggestion"
              onClick={() => pickShow("over")}
            />
            <Tile
              label="Status"
              value={mine?.submittedAt ? "Submitted" : totals.requested ? "Draft" : "Not started"}
              sub={mine?.submittedAt ? new Date(mine.submittedAt).toLocaleString() : sharedEnabled ? "saved for the commercial team as you type" : "saved in this browser as you type"}
              tone={mine?.submittedAt ? "text-emerald-700" : undefined}
              hint="Go to your requests and the Submit button"
              onClick={() => {
                if (totals.lines) {
                  setShow("requested");
                  setLimit(PAGE);
                }
                submitRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                submitRef.current?.focus({ preventScroll: true });
              }}
            />
          </section>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Your share of each brand">
            <span className="text-zinc-500">Your share of each brand (click to show only that brand):</span>
            {brands.map((b) => (
              <button
                key={b}
                onClick={() => {
                  setBrand(brand === b ? "" : b);
                  setLimit(PAGE);
                }}
                aria-pressed={brand === b}
                className={`rounded-full border px-2.5 py-0.5 ${brand === b ? "border-violet-600 bg-violet-700 text-white" : "border-zinc-300 bg-white text-zinc-700 hover:border-violet-400"}`}
              >
                {b} <span className="font-semibold">{(shares[b] * 100).toFixed(1)}%</span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-zinc-500">
            Your sales are estimated: the item&apos;s sales × your store&apos;s share of the brand. The file has no item-by-store sales yet. Forward cover is the weeks the total stock lasts at 2026&apos;s weekly sales so far (red under {LOW_COVER_WEEKS}{" "}
            weeks). Total stock is the file&apos;s figure; the warehouse and stores split is estimated from the warehouses&apos; share of all
            stock. Click an item for its details. Requests more than {Math.round((OVER_LIMIT - 1) * 100)}% above the
            suggestion are shown in red: add a reason.
          </p>
          <p className="mt-2 rounded-md border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-900">
            {noWarehouseSplit ? (
              <>The file has no warehouse stock split, so everything you enter goes to Commercial.</>
            ) : (
              <>
                <span className="font-semibold">Warehouse first:</span> enter what you need. The warehouse covers what it has (estimated) by transfer, and
                only the rest goes to Commercial as an order. &quot;Available in warehouse&quot; means nothing goes to Commercial for that item. Red
                and &quot;over&quot; are worked out on the part that goes to Commercial.
              </>
            )}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setLimit(PAGE);
              }}
              placeholder="Search item, code, collection or vendor"
              className="min-w-72 flex-1 rounded-md border border-zinc-300 px-3 py-1.5"
            />
            <select value={brand} onChange={(e) => setBrand(e.target.value)} className="rounded-md border border-zinc-300 px-2 py-1.5">
              <option value="">All my brands</option>
              {brands.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
            <select value={show} onChange={(e) => setShow(e.target.value as typeof show)} className="rounded-md border border-zinc-300 px-2 py-1.5">
              <option value="all">All items</option>
              <option value="suggested">With a suggestion</option>
              <option value="requested">My requests</option>
              <option value="over">Above suggestion</option>
            </select>
            {anyFilter && (
              <span className="text-xs text-violet-800">
                Filtered by {[on.item && "item", on.vendor && "vendor", on.stock && "stock"].filter(Boolean).join(", ")} ·{" "}
                <button onClick={() => setFilter(NO_FILTERS)} className="font-medium underline hover:text-violet-950">
                  Clear filters
                </button>
              </span>
            )}
            <button
              ref={submitRef}
              onClick={() => {
                // Every request above the suggestion needs a reason first.
                if (overWithoutNote > 0 || unlisted.length > 0) {
                  setSubmitError(true);
                  if (overWithoutNote > 0) setShow("over");
                  return;
                }
                setSubmitError(false);
                submitDemand(store.code);
              }}
              disabled={!totals.lines}
              title={totals.requested && !totals.lines ? "Everything you need is available in the warehouse: nothing to send to Commercial" : undefined}
              className="ml-auto rounded-md bg-violet-700 px-4 py-1.5 font-medium text-white hover:bg-violet-800 disabled:opacity-50"
            >
              {mine?.submittedAt ? "Submit again" : "Submit demand"}
            </button>
          </div>
          {unlisted.length > 0 && (
            <p className={`mt-2 text-sm text-red-700 ${submitError ? "font-semibold" : ""}`}>
              {unlisted.length} earlier {unlisted.length === 1 ? "request is" : "requests are"} for items no longer in your list ({unlisted.slice(0, 5).join(", ")}
              {unlisted.length > 5 ? ", …" : ""}).{" "}
              <button onClick={() => removeRequests(store.code, unlisted)} className="font-medium underline hover:text-red-900">
                Remove {unlisted.length === 1 ? "it" : "them"}
              </button>
            </p>
          )}
          {overWithoutNote > 0 && (
            <p className={`mt-2 text-sm text-red-700 ${submitError ? "font-semibold" : ""}`}>
              {overWithoutNote} {overWithoutNote === 1 ? "request is" : "requests are"} above the suggestion without a reason.
              {submitError && " Add a reason to each red line, then submit."}
            </p>
          )}

          <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
                <tr>
                  {th("name", "Item", {
                    filter: (
                      <FilterButton label="items" active={on.item}>
                        <ItemFilter value={filters.item} set={setFilter} />
                      </FilterButton>
                    ),
                  })}
                  {th("vendor", "Vendor", {
                    filter: (
                      <FilterButton label="vendors" active={on.vendor}>
                        <VendorFilter vendors={vendors} chosen={filters.vendors} set={setFilter} />
                      </FilterButton>
                    ),
                  })}
                  {th("myQty25", <>My sales &apos;25</>, { right: true, title: "Estimated from your share of the brand" })}
                  {th("myQty26", <>My sales &apos;26</>, { right: true, title: "Estimated from your share of the brand" })}
                  {th("myMonthly", "My avg / month (est.)", { right: true, title: "Your store's average units a month in 2026 so far (estimated)" })}
                  {th("allQty26", <>All stores &apos;26</>, { right: true })}
                  {th("allMonthly", "All stores avg / month", { right: true, title: "Average units a month across all stores in 2026 so far" })}
                  {th("warehouseStock", "Warehouse SOH (est.)", { right: true, title: "Estimated: total × the warehouses' share of all stock" })}
                  {th("storesStock", "Stores stock (est.)", { right: true, title: "Estimated: total × the stores' share of all stock" })}
                  {th("stock", "Total stock", {
                    right: true,
                    filter: (
                      <FilterButton label="total stock" active={on.stock}>
                        <StockFilter f={filters} set={setFilter} />
                      </FilterButton>
                    ),
                  })}
                  {th("forwardCover", "Fwd cover (wks)", { right: true, title: "Total stock ÷ units sold a week in 2026 so far" })}
                  {th("suggested", "Suggested", { right: true })}
                  {th("requested", "My qty", { right: true })}
                  <th className="px-3 py-2">Reason / note</th>
                </tr>
              </thead>
              <tbody>
                {visible.slice(0, limit).map((l) => (
                  <Row key={`${store.code}-${l.code}`} line={l} store={store.code} request={requests[l.code]} onOpen={() => setOpenCode(l.code)} />
                ))}
              </tbody>
            </table>
            {!visible.length && <p className="p-4 text-sm text-zinc-500">No items match{anyFilter ? " the filters" : ""}.</p>}
          </div>
          {visible.length > limit && (
            <button onClick={() => setLimit(limit + PAGE * 5)} className="mt-3 text-sm text-violet-700 hover:underline">
              Show more ({num(visible.length - limit)} more items)
            </button>
          )}
          {openLine && dataDate && (
            <ItemDetails
              key={`${store.code}-${openLine.code}`}
              line={openLine}
              store={store.code}
              storeName={`${store.code} · ${store.name}`}
              request={requests[openLine.code]}
              dataDate={dataDate}
              windowWeeks={windowWeeks}
              onClose={closePanel}
              onFilter={filterFromPanel}
            />
          )}
        </>
      )}
    </main>
  );
}

function Row({
  line: l,
  store,
  request,
  onOpen,
}: {
  line: DemandLine;
  store: string;
  request?: { qty: number; note: string };
  onOpen: () => void;
}) {
  const { qty, over, qtyInput, overText, noteInput } = useRequestEditor(store, l, request);
  const stockCell = (n: number | null) => (n === null ? "–" : num(n));
  return (
    <tr className={`border-t border-zinc-100 ${over !== null ? "bg-red-50" : qty > 0 ? "bg-violet-50/40" : ""}`}>
      <td className="max-w-80 px-3 py-2">
        <button onClick={onOpen} aria-haspopup="dialog" className="block w-full text-left" title="Show the item's details">
          <span className="block truncate font-medium text-zinc-900 hover:text-violet-700 hover:underline">{l.name}</span>
          <span className="block truncate text-xs text-zinc-500">
            {l.code} · {l.brand}
            {l.collection && ` · ${l.collection}`}
          </span>
        </button>
      </td>
      <td className="max-w-48 truncate px-3 py-2 text-zinc-600" title={l.vendor}>{l.vendor}</td>
      <td className="px-3 py-2 text-right tabular-nums text-zinc-600">{num(l.myQty25)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-zinc-900">{num(l.myQty26)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-zinc-900">{avg(l.myMonthly)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-zinc-600">{num(l.allQty26)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-zinc-600">{avg(l.allMonthly)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-zinc-600">{stockCell(l.warehouseStock)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-zinc-600">{stockCell(l.storesStock)}</td>
      <td className={`px-3 py-2 text-right tabular-nums ${l.stock <= 0 ? "text-red-700" : "text-zinc-900"}`}>{num(l.stock)}</td>
      <td className={`px-3 py-2 text-right tabular-nums ${coverTone(l.forwardCover)}`}>{wks(l.forwardCover)}</td>
      <td className="px-3 py-2 text-right font-medium tabular-nums text-zinc-900">{num(l.suggested)}</td>
      <td className="px-3 py-2 text-right">
        {qtyInput}
        {overText}
      </td>
      <td className="px-3 py-2">{noteInput}</td>
    </tr>
  );
}

function SortHeader({
  label,
  active,
  dir,
  right,
  title,
  filter,
  onClick,
}: {
  label: React.ReactNode;
  active: boolean;
  dir: SortDir;
  right?: boolean;
  title?: string;
  /** Optional filter button shown after the label. */
  filter?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <th
      className={`px-3 py-2 ${right ? "text-right" : ""}`}
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
    >
      <button
        onClick={onClick}
        title={title ? `${title}. Click to sort.` : "Click to sort"}
        className={`inline-flex items-center gap-1 hover:text-zinc-900 ${active ? "font-semibold text-violet-700" : ""}`}
      >
        {label}
        <span aria-hidden="true" className={active ? "" : "text-zinc-300"}>
          {active ? (dir === "asc" ? "▲" : "▼") : "↕"}
        </span>
      </button>
      {filter}
    </th>
  );
}

function Tile({
  label,
  value,
  sub,
  tone,
  active = false,
  hint,
  onClick,
}: {
  label: string;
  value: string;
  sub: string;
  tone?: string;
  active?: boolean;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      title={active ? "Click again to show all items" : hint}
      className={`group rounded-lg border bg-white p-4 text-left transition hover:border-violet-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-violet-600 ${active ? "border-violet-600 ring-2 ring-violet-200" : "border-zinc-200"}`}
    >
      <p className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-zinc-500">
        {label}
        <span className={`normal-case tracking-normal text-violet-700 transition ${active ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
          {active ? "Showing ✓" : "Show →"}
        </span>
      </p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${tone ?? "text-zinc-900"}`}>{value}</p>
      <p className="mt-1 text-xs text-zinc-500">{sub}</p>
    </button>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 text-sm text-zinc-600 sm:px-6">{children}</main>;
}
