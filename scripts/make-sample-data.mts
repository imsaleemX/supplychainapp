// Makes public/sample/sample-sales-stock.xlsx: MADE-UP data in the same layout
// as the real multi-brand Excel export (issue #34): an item sheet with brand,
// vendor, item group/department/class and VPN (collection) columns, and a
// brand × month sheet for 2026. So the live site has something to show before
// anyone uploads their own file. No real brands, vendors, items or costs.
//
// Run: npm run sample-data   (works from any folder)
// The random numbers use a fixed seed and the file date is fixed, so running
// it again makes exactly the same file (git shows no change).

import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildWorkbook, type Cell } from "../lib/xlsx.ts";

// Small seeded random number generator (mulberry32).
let seed = 20261207;
function rand() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (lo: number, hi: number) => lo + rand() * (hi - lo);
const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)];
const round2 = (n: number) => Math.round(n * 100) / 100;

const DAYS_2026 = 344; // export date 10 Dec 2026

const BRANDS = ["Demo Brand Alpha", "Demo Brand Beta", "Demo Brand Gamma"];
// 2026 month pattern (share of a normal month): a busy spring and a quieter summer.
const MONTH_WEIGHT = [0.9, 1.1, 1.4, 1.3, 1.0, 0.8, 0.7, 0.8, 0.9, 1.0, 1.0, 1.1];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DEC_DAYS = 10; // December so far
const COLLECTIONS = ["Starlight", "Ocean", "Meadow", "Orbit", "Pebble", "Harbour", "Cedar", "Lantern"];

// Made-up vendors: what they make and their typical unit cost.
const VENDORS: { name: string; products: string[]; cost: number[] }[] = [
  { name: "Demo Vendor 01 - Prayer Beads", products: ["Subha 8mm", "Subha 99 Beads", "Subha 33 Beads"], cost: [8, 45] },
  { name: "Demo Vendor 02 - Silver Jewellery", products: ["Silver Necklace", "Silver Bracelet", "Silver Ring"], cost: [20, 160] },
  { name: "Demo Vendor 03 - Gold Plated Jewellery", products: ["Gold Plated Pendant", "Gold Plated Chain", "Gold Plated Earrings"], cost: [6, 40] },
  { name: "Demo Vendor 04 - Leather Goods", products: ["Leather Wallet", "Leather Card Holder", "Leather Belt"], cost: [9, 35] },
  { name: "Demo Vendor 05 - Travel Bags", products: ["Laptop Sleeve 13in", "Laptop Sleeve 16in", "Travel Pouch"], cost: [7, 30] },
  { name: "Demo Vendor 06 - Home Decor", products: ["Wooden Tray", "Ceramic Vase", "Candle Holder"], cost: [5, 50] },
  { name: "Demo Vendor 07 - Drinkware", products: ["Water Flask 500ml", "Travel Mug", "Glass Bottle"], cost: [4, 18] },
  { name: "Demo Vendor 08 - Gift Packaging", products: ["Gift Box Small", "Gift Bag Large", "Ribbon Roll"], cost: [0.5, 6] },
  { name: "Demo Vendor 09 - Souvenirs", products: ["Fridge Magnet", "Keychain", "Mini Model"], cost: [1, 12] },
  { name: "Demo Vendor 10 - Textiles", products: ["Prayer Mat", "Scarf", "Cushion Cover"], cost: [6, 28] },
  { name: "Demo Vendor 11 - Stationery", products: ["Notebook A5", "Pen Set", "Journal"], cost: [2, 15] },
  { name: "Demo Vendor 12 - Fragrance", products: ["Oud Oil 6ml", "Incense Burner", "Room Spray"], cost: [5, 60] },
];
const COLOURS = ["Black", "Blue", "Green", "Red", "Pearl", "Rose", "Sand", "Ivory", "Navy", "Turquoise", "Amber", "Grey"];

// Stock profiles, so the dashboard shows every kind of situation.
type Profile = { share: number; stockWeeks: [number, number]; history: "steady" | "growing" | "new" | "dead" };
const PROFILES: Profile[] = [
  { share: 0.08, stockWeeks: [0, 0], history: "growing" }, // out of stock, still selling
  { share: 0.14, stockWeeks: [1, 15], history: "growing" }, // order now
  { share: 0.1, stockWeeks: [25, 40], history: "steady" }, // order soon
  { share: 0.33, stockWeeks: [45, 100], history: "steady" }, // ok
  { share: 0.15, stockWeeks: [120, 400], history: "steady" }, // overstock
  { share: 0.08, stockWeeks: [10, 60], history: "new" }, // launched in 2026
  { share: 0.12, stockWeeks: [0, 0], history: "dead" }, // no sales in 90 days (liquidate)
];

const HEADER: Cell[] = [
  "Item Code", "Item", "Qty'YTD", "Sales YTD", "STK Qty", "Unit Cost", "Avg. Cost", "TOT GP %(GP+VFP)", "Stock Value",
  "Qty'25", "Qty'24", "Qty'23", "Purchase Qty 26", "Purchase Value 26", "COGS 26", "Vendor",
  "Item Group", "Item Department", "Item Class", "Brand", "VPN", "Purchase 25",
];
// Units and sales value per brand in 2026, for the brand × month sheet.
const brandTotals = new Map(BRANDS.map((b) => [b, { qty: 0, value: 0, cost: 0 }]));

const rows: Cell[][] = [HEADER];
let n = 0;
VENDORS.forEach((vendor, vendorIndex) => {
  const brand = BRANDS[vendorIndex % BRANDS.length];
  const group = vendor.name.split(" - ")[1];
  const count = 14 + Math.floor(rand() * 12);
  for (let i = 0; i < count; i++) {
    n++;
    const r = rand();
    let acc = 0;
    const profile = PROFILES.find((p) => (acc += p.share) >= r) ?? PROFILES[3];
    const product = pick(vendor.products);
    const line = rand() < 0.8 ? pick(COLLECTIONS) : null; // 1 in 5 items has no collection ("-")
    const name = `Demo ${line ? `${line} ` : ""}${product} ${pick(COLOURS)} #${String(n).padStart(4, "0")}`;
    const unitCost = round2(between(vendor.cost[0], vendor.cost[1]));
    const price = unitCost * between(2.2, 4);
    const perWeek = profile.history === "dead" ? 0 : Math.max(0.3, between(0.5, 40) ** between(0.8, 1.1));

    // Yearly units: 2026 so far, and earlier years shaped by the history.
    const qty26 = Math.round(perWeek * 52 * (DAYS_2026 / 365) * between(0.85, 1.15));
    const growth = profile.history === "growing" ? between(0.15, 0.6) : between(-0.15, 0.2);
    const back = (years: number) => Math.round((qty26 * (365 / DAYS_2026)) / (1 + growth) ** years);
    let [qty25, qty24, qty23] = [back(1), back(2), back(3)];
    if (profile.history === "new") [qty25, qty24, qty23] = [0, 0, 0];
    if (profile.history === "dead") {
      // Sold in earlier years, nothing recently.
      [qty25, qty24, qty23] = [Math.round(between(20, 300)), Math.round(between(20, 300)), Math.round(between(0, 200))];
    }
    if (rand() < 0.3) qty23 = 0;

    const sales26 = round2(qty26 * price);
    const stockQty =
      profile.history === "dead"
        ? Math.round(between(20, 600))
        : Math.round(perWeek * between(profile.stockWeeks[0], profile.stockWeeks[1]));
    const stockValue = round2(stockQty * unitCost);
    const cogs26 = round2(qty26 * unitCost);
    const gp = sales26 > 0 ? round2((sales26 - cogs26) / sales26) : null;
    const purchase26 = profile.history === "dead" ? 0 : Math.round(qty26 * between(0.4, 1.2));
    const purchase25 = Math.round(qty25 * between(0.5, 1.3));
    const t = brandTotals.get(brand)!;
    t.qty += qty26;
    t.value += sales26;
    t.cost += cogs26;

    rows.push([
      `DEMO-${String(n).padStart(4, "0")}`,
      name,
      qty26,
      sales26,
      stockQty,
      unitCost,
      "-",
      gp ?? "-",
      stockValue,
      qty25,
      qty24,
      qty23,
      purchase26 || "-",
      round2(purchase26 * unitCost),
      cogs26,
      vendor.name,
      group,
      `${group} - ${product.split(" ").slice(-1)[0]}`,
      product,
      brand,
      line ? `DEMO ${line.toUpperCase()}` : "-",
      purchase25,
    ]);
  }
});

// Brand × month sheet: each brand's 2026 units and sales spread over the
// months by MONTH_WEIGHT (December only up to the export date).
const weights = MONTH_WEIGHT.map((w, i) => (i === 11 ? (w * DEC_DAYS) / 31 : w));
const weightSum = weights.reduce((a, b) => a + b, 0);
const monthRows: Cell[][] = [
  ["", ...["Sales Value 2026", "Sales Qty 2026", "GP % 2026", "Average Sales Price 2026"].flatMap((m) => BRANDS.map((_, i) => (i === 0 ? m : "")))],
  ["Brand", ...[0, 1, 2, 3].flatMap(() => BRANDS)],
  ["Month", ...[0, 1, 2, 3].flatMap(() => BRANDS)],
  ...MONTH_NAMES.map((month, m) => {
    const cells: Cell[] = [month];
    const per = BRANDS.map((b) => {
      const t = brandTotals.get(b)!;
      const share = weights[m] / weightSum;
      return { qty: Math.round(t.qty * share), value: round2(t.value * share), gp: t.value > 0 ? round2(1 - t.cost / t.value) : 0 };
    });
    cells.push(...per.map((p) => p.value), ...per.map((p) => p.qty), ...per.map((p) => p.gp), ...per.map((p) => (p.qty ? round2(p.value / p.qty) : 0)));
    return cells;
  }),
];

// Paths are worked out from this script's own location, not the current folder.
const folder = fileURLToPath(new URL("../public/sample/", import.meta.url));
const file = fileURLToPath(new URL("../public/sample/sample-sales-stock.xlsx", import.meta.url));
mkdirSync(folder, { recursive: true });
writeFileSync(
  file,
  buildWorkbook(
    [
      { name: "Item Wise Vendor Wise Detail", rows },
      { name: "Brand Wise Monthly Sales", rows: monthRows },
    ],
    { fileDate: new Date(2026, 11, 10) },
  ),
);
console.log(`Wrote ${file}: ${rows.length - 1} made-up items, ${VENDORS.length} vendors, ${BRANDS.length} brands`);
