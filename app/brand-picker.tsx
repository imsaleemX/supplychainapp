"use client";

import { setBrand, useBrand, useData } from "@/lib/store";

/** Brand filter in the top bar: every page then shows only that brand's items. */
export default function BrandPicker() {
  const data = useData({ allBrands: true });
  const brand = useBrand();
  const brands = data.status === "ready" ? data.brands : [];
  if (brands.length < 2) return null;
  const value = brands.includes(brand) ? brand : "";
  return (
    <label className="ml-auto flex items-center gap-2 text-zinc-600">
      Brand
      <select
        value={value}
        onChange={(e) => setBrand(e.target.value)}
        className={`max-w-56 rounded-md border px-2 py-1 text-sm ${value ? "border-violet-400 bg-violet-50 text-violet-800" : "border-zinc-300"}`}
      >
        <option value="">All brands</option>
        {brands.map((b) => (
          <option key={b} value={b}>
            {b}
          </option>
        ))}
      </select>
    </label>
  );
}
