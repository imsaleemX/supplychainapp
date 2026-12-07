// Draft orders: the shape of a saved draft, and a safe reader for what the
// browser has stored. Pure functions so they can be tested; saving lives in
// lib/store.ts.

export type DraftLine = {
  code: string;
  name: string;
  /** Quantity to order; starts as the suggested quantity, can be updated. */
  qty: number;
  unitCost: number;
};

/** Vendor name → row key → line. */
export type Drafts = Record<string, Record<string, DraftLine>>;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Keeps only well-formed lines (positive quantity, valid numbers); drops vendors left empty. */
export function parseDrafts(raw: unknown): Drafts {
  const out: Drafts = {};
  if (!isObject(raw)) return out;
  for (const [vendor, lines] of Object.entries(raw)) {
    if (!isObject(lines)) continue;
    const kept: Record<string, DraftLine> = {};
    for (const [key, l] of Object.entries(lines)) {
      if (
        isObject(l) &&
        typeof l.code === "string" &&
        typeof l.name === "string" &&
        isFiniteNumber(l.qty) &&
        l.qty > 0 &&
        isFiniteNumber(l.unitCost) &&
        l.unitCost >= 0
      ) {
        kept[key] = { code: l.code, name: l.name, qty: l.qty, unitCost: l.unitCost };
      }
    }
    if (Object.keys(kept).length) out[vendor] = kept;
  }
  return out;
}
