// Collections: SKUs of one design that differ only in colour, letter or style
// code. The Excel has no collection column, so groups are worked out from the
// item name (owner's choice): drop the style code after " #" and a variant in
// brackets at the end, then items of the same vendor whose names now match are
// one group. Pure functions only, so they can be tested.

/** The collection name of an item: its name without the style code and the trailing variant. */
export function groupBaseName(name: string): string {
  return name
    .replace(/ /g, " ")
    .replace(/\s#.*$/, "") // "… Necklace (W) #ABC123" → "… Necklace (W)"
    .replace(/\s*\([^()]*\)\s*$/, "") // "… Pendant (A)" → "… Pendant"
    .replace(/\s+/g, " ")
    .trim();
}

/** Items with the same key belong to the same collection. */
export function groupKey(item: { vendor: string; name: string }): string {
  return `${item.vendor}|${groupBaseName(item.name).toLowerCase()}`;
}

export type Row<T> =
  | { kind: "item"; item: T }
  | { kind: "group"; key: string; name: string; vendor: string; members: T[] };

/**
 * Turns a sorted list into table rows: items of one collection become one group
 * row, placed where its first member was. A collection with only one item in
 * the list stays a plain item row.
 */
export function groupRows<T extends { vendor: string; name: string }>(list: T[]): Row<T>[] {
  const byKey = new Map<string, T[]>();
  for (const item of list) {
    const k = groupKey(item);
    const members = byKey.get(k);
    if (members) members.push(item);
    else byKey.set(k, [item]);
  }
  const rows: Row<T>[] = [];
  const placed = new Set<string>();
  for (const item of list) {
    const k = groupKey(item);
    const members = byKey.get(k)!;
    if (members.length < 2) rows.push({ kind: "item", item });
    else if (!placed.has(k)) {
      placed.add(k);
      rows.push({ kind: "group", key: k, name: groupBaseName(item.name) || item.name, vendor: item.vendor, members });
    }
  }
  return rows;
}

export type Summed = {
  count: number;
  stockQty: number;
  stockValue: number;
  monthlySales: number;
  /** Stock value (negatives as zero) ÷ weekly sales cost of the last 90 days. */
  forwardCover: number | null;
  /** Stock value (negatives as zero) ÷ weekly sales cost of this month. */
  spotCover: number | null;
};

/** Adds up rows of the All items table (the totals row and each group row). */
export function sumRows(
  rows: { stockQty: number; stockValue: number; salesCost90: number; salesCostMtd: number }[],
  mtdDays: number,
): Summed {
  let stockQty = 0;
  let stockValue = 0;
  let stockForCover = 0;
  let sales90 = 0;
  let salesMtd = 0;
  for (const r of rows) {
    stockQty += r.stockQty;
    stockValue += r.stockValue;
    stockForCover += Math.max(r.stockValue, 0);
    sales90 += r.salesCost90;
    salesMtd += r.salesCostMtd;
  }
  const weekly = sales90 / (90 / 7);
  const mtdWeekly = mtdDays > 0 ? (salesMtd / mtdDays) * 7 : 0;
  return {
    count: rows.length,
    stockQty,
    stockValue,
    monthlySales: sales90 / 3,
    forwardCover: weekly > 0 ? stockForCover / weekly : null,
    spotCover: mtdWeekly > 0 ? stockForCover / mtdWeekly : null,
  };
}
