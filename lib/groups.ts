// Collections (product lines): SKUs that belong to one line, such as all the
// necklaces, rings and earrings of one design family. The multi-brand export
// has a "VPN" column with the collection: that is used when it is filled in
// (issue #34). Otherwise the line is read from the item name (owner's choice):
//
// 1. Look only at the words before the style code (" #…").
// 2. Skip the words in front that are not a line name, for this vendor:
//    - words with a digit or no letters ("925", "2-26", "-"),
//    - the vendor's brand word (the first word of at least half its items),
//      and its sub-brands written as "Brand-Something",
//    - category words: a word followed by 3 or more different words across
//      the vendor's items (e.g. "Jewellery Ring", "Jewellery Necklace", …).
// 3. The first word left is the line name; a short word (3 letters or less,
//    like "The" or "La") takes the next word with it.
//
// Items of the same vendor with the same line name are one collection.
// Pure functions only, so they can be tested.

type Named = { vendor: string; name: string; collection?: string };

/** The collection from the file's "VPN" column, or null when it is empty or "-". */
export function fileCollection(item: { collection?: string }): string | null {
  const c = (item.collection ?? "").replace(/\s+/g, " ").trim();
  return c && /\p{L}|\d/u.test(c) ? c : null;
}

const wordsOf = (name: string) =>
  name
    .replace(/ /g, " ")
    .replace(/\s#.*$/, "")
    .split(/\s+/)
    .filter(Boolean);

/** Words that can never be a line name: sizes, codes, seasons and punctuation. */
const notAName = (w: string) => /\d/.test(w) || !/\p{L}/u.test(w);

/** Most different words that may follow a line name before it counts as a category word. */
const CATEGORY_FOLLOWERS = 3;

export type Collection = { key: string; name: string };

/**
 * Works out every item's collection from the whole item list (the brand and
 * category words are found per vendor). Returns a lookup by vendor and name.
 */
export function findCollections(items: Named[]): (item: Named) => Collection {
  const byVendor = new Map<string, string[][]>();
  for (const it of items) {
    const list = byVendor.get(it.vendor) ?? [];
    list.push(wordsOf(it.name));
    byVendor.set(it.vendor, list);
  }

  const skipWords = new Map<string, Set<string>>();
  for (const [vendor, names] of byVendor) {
    const followers = new Map<string, Set<string>>();
    const firstWord = new Map<string, number>();
    for (const words of names) {
      const lower = words.map((w) => w.toLowerCase());
      if (lower[0]) firstWord.set(lower[0], (firstWord.get(lower[0]) ?? 0) + 1);
      for (let i = 0; i < lower.length - 1; i++) {
        const set = followers.get(lower[i]) ?? new Set<string>();
        set.add(lower[i + 1]);
        followers.set(lower[i], set);
      }
    }
    const skip = new Set<string>();
    for (const [w, set] of followers) if (set.size >= CATEGORY_FOLLOWERS) skip.add(w);
    if (names.length >= 2) for (const [w, n] of firstWord) if (n * 2 >= names.length) skip.add(w);
    // A sub-brand written as "Brand-Something" is a brand word too.
    for (const w of firstWord.keys()) {
      const head = w.split("-")[0];
      if (head !== w && skip.has(head)) skip.add(w);
    }
    skipWords.set(vendor, skip);
  }

  const cache = new Map<string, Collection>();
  return (item) => {
    const fromFile = fileCollection(item);
    if (fromFile) return { key: `vpn|${fromFile.toLowerCase()}`, name: fromFile };
    const id = `${item.vendor}|${item.name}`;
    const hit = cache.get(id);
    if (hit) return hit;
    const skip = skipWords.get(item.vendor) ?? new Set<string>();
    const words = wordsOf(item.name);
    let i = 0;
    while (i < words.length && (notAName(words[i]) || skip.has(words[i].toLowerCase()))) i++;
    let name: string;
    if (i >= words.length) name = words.filter((w) => !notAName(w)).join(" ") || item.name.trim();
    else {
      name = words[i];
      if (name.length <= 3 && words[i + 1] && !notAName(words[i + 1])) name += ` ${words[i + 1]}`;
    }
    const c = { key: `${item.vendor}|${name.toLowerCase()}`, name };
    cache.set(id, c);
    return c;
  };
}

export type Row<T> =
  | { kind: "item"; item: T }
  | { kind: "group"; key: string; name: string; vendor: string; members: T[] };

/**
 * Turns a sorted list into table rows: items of one collection become one group
 * row, placed where its first member was. A collection with only one item in
 * the list stays a plain item row.
 */
export function groupRows<T extends Named>(list: T[], collectionOf: (item: T) => Collection): Row<T>[] {
  const byKey = new Map<string, T[]>();
  for (const item of list) {
    const k = collectionOf(item).key;
    const members = byKey.get(k);
    if (members) members.push(item);
    else byKey.set(k, [item]);
  }
  const rows: Row<T>[] = [];
  const placed = new Set<string>();
  for (const item of list) {
    const c = collectionOf(item);
    const members = byKey.get(c.key)!;
    if (members.length < 2) rows.push({ kind: "item", item });
    else if (!placed.has(c.key)) {
      placed.add(c.key);
      const vendors = new Set(members.map((m) => m.vendor));
      const vendor = vendors.size === 1 ? item.vendor : `${vendors.size} vendors`;
      rows.push({ kind: "group", key: c.key, name: c.name, vendor, members });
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
