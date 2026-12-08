// Sorting for the tables (owner's request: high to low). Pure, so it can be tested.

export type SortDir = "desc" | "asc";

/**
 * Sorts rows by a number. "desc" = high to low. Rows without a value (null)
 * always go last, whichever way the list is sorted. Ties keep their order.
 */
export function sortByNumber<T>(rows: T[], value: (row: T) => number | null, dir: SortDir): T[] {
  return rows
    .map((row, index) => ({ row, index, v: value(row) }))
    .sort((a, b) => {
      if (a.v === null && b.v === null) return a.index - b.index;
      if (a.v === null) return 1;
      if (b.v === null) return -1;
      const diff = dir === "desc" ? b.v - a.v : a.v - b.v;
      return diff || a.index - b.index;
    })
    .map((x) => x.row);
}

/**
 * Next state when a column header is clicked: a new column starts high to low
 * (or A→Z for text columns, firstDir "asc"); the same column flips.
 */
export function nextSort<K extends string>(
  current: { key: K; dir: SortDir } | null,
  key: K,
  firstDir: SortDir = "desc",
): { key: K; dir: SortDir } {
  return current && current.key === key ? { key, dir: current.dir === "desc" ? "asc" : "desc" } : { key, dir: firstDir };
}

/** Sorts rows by text, A→Z ("asc") or Z→A ("desc"), ignoring case. Ties keep their order. */
export function sortByText<T>(rows: T[], value: (row: T) => string, dir: SortDir): T[] {
  return rows
    .map((row, index) => ({ row, index, v: value(row) }))
    .sort((a, b) => {
      const diff = a.v.localeCompare(b.v, undefined, { sensitivity: "base" });
      return (dir === "asc" ? diff : -diff) || a.index - b.index;
    })
    .map((x) => x.row);
}
