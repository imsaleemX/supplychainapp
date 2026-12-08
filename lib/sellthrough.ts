// Sell-through bands and the vendor-wise summary (Sell-through tab).
// Pure functions so they can be tested.

import { sellThrough, type Item } from "./cover.ts";

export type Band = "all" | "high" | "medium" | "low";

/** High = 70% or more, medium = 30–70%, low = under 30%. */
export function bandOf(v: number | null): Exclude<Band, "all"> | null {
  if (v === null) return null;
  return v >= 0.7 ? "high" : v >= 0.3 ? "medium" : "low";
}

export const inBand = (v: number | null, band: Band) => band === "all" || bandOf(v) === band;

export type VendorSellThrough = {
  vendor: string;
  items: number;
  sold: number;
  stock: number;
  /** Vendor total: units sold ÷ (units sold + units in stock), or null with nothing to sell. */
  sellThrough: number | null;
  high: number;
  medium: number;
  low: number;
};

/** Sum of sold and of stock (negative stock as 0), and the sell-through of the totals. */
export function totalSellThrough(items: Item[]): { sold: number; stock: number; sellThrough: number | null } {
  const sold = items.reduce((t, i) => t + Math.max(i.qty26, 0), 0);
  const stock = items.reduce((t, i) => t + Math.max(i.stockQty, 0), 0);
  return { sold, stock, sellThrough: sold + stock > 0 ? sold / (sold + stock) : null };
}

/** One row per vendor: its totals and how many of its items are high, medium and low. */
export function vendorSellThrough(items: Item[]): VendorSellThrough[] {
  const byVendor = new Map<string, Item[]>();
  for (const i of items) byVendor.set(i.vendor, [...(byVendor.get(i.vendor) ?? []), i]);
  return [...byVendor.entries()].map(([vendor, list]) => {
    const count = (b: Exclude<Band, "all">) => list.filter((i) => bandOf(sellThrough(i)) === b).length;
    return { vendor, items: list.length, ...totalSellThrough(list), high: count("high"), medium: count("medium"), low: count("low") };
  });
}
