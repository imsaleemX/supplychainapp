# Spec: Supply Chain Manager view — "Never run out of what sells"

> Version 2 (7 Dec 2026). Replaces the first, table-only dashboard.
> Detailed tasks are in [backlog.md](backlog.md).
> This repo is **public**: no real vendor names, item names or costs in this file, the backlog or the code. Examples use made-up data.

## 1. The problem

Our best-selling items run out of stock because nobody sees in time that they need to be reordered. A new order takes **16–19 weeks** to reach the warehouse, so by the time an item looks low on the shelf, it is already too late. Every week out of stock is lost sales we can't get back. Meanwhile, cash is tied up in items that don't sell.

## 2. The user

**The Supply Chain Manager.** Works vendor by vendor. Needs to answer three questions each week:

1. Which items are going to run out, and how much sales will we lose?
2. What should I order, from which vendor, and how much?
3. When is the last safe day to place that order?

(Finance/Shipping and the Vendor portal from the whiteboard sketch are separate views, later. See "Out of scope".)

## 3. The one core action

**Pick a vendor → see its items ranked by urgency → open an item to see its sales history and the suggested order → generate the order for that vendor.**

## 4. Objectives of the view

| Objective | How the view shows it |
|---|---|
| **Stop loss of sales** | "Sales at risk" figure: the sales value we will lose while an item is out of stock before the next delivery can arrive. |
| **Stop being out of stock** | Every item gets a "last order date". Items past that date are red and come first. |
| **Study the fast sellers** | "Top selling items" per vendor, ranked by units sold per week and sell-through, with a 2023–2027 yearly sales chart. |

## 5. Screen design (high level)

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Supply Chain Manager                 [Upload Excel]  data as of 07-Dec-26 │
│ ┌──────────┐ ┌──────────────┐ ┌─────────────┐ ┌──────────────────────┐   │
│ │ Sales at │ │ Out of stock │ │ Order now   │ │ Suggested order value│   │
│ │ risk     │ │ (selling)    │ │ (past last  │ │ (all vendors)        │   │
│ │ 1.2M     │ │ 32 items     │ │ order date) │ │ 410K                 │   │
│ └──────────┘ └──────────────┘ └─────────────┘ └──────────────────────┘   │
├───────────────────────┬──────────────────────────────────────────────────┤
│ ▽ Vendors  [search]   │ Vendor A  · China · lead time 19 wks              │
│                       │ 7 urgent · Sales at risk 85K · [Generate order]   │
│ ● Vendor A    7 urgent│                                                   │
│ ● Vendor B    5 urgent│ Top selling items            sort: urgency ▾      │
│ ● Vendor C    2 order │ ★ Item 1  ██████ 42/wk  Out of stock    ORDER NOW ▸│
│ ○ Vendor D    ok      │ ★ Item 2  ████   30/wk  3 wks cover     ORDER NOW ▸│
│ ○ Vendor E    ok      │ ★ Item 3  ███    18/wk  21 wks cover   by 02-Feb ▸│
│  …                    │   Item 4  █      4/wk   80 wks cover    ok        ▸│
└───────────────────────┴──────────────────────────────────────────────────┘
                     click an item ▸  opens the side panel:
                                    ┌──────────────────────────────────┐
                                    │ Item 1                         ✕ │
                                    │ Yearly sales (units)              │
                                    │  ▇   ▇▇  ▇▇▇  ▇▇▇▇  ▇▇▇▇▇(green)  │
                                    │  23  24   25   26    27 forecast  │
                                    │ Stock 0 · On order 0 · 42/wk      │
                                    │ ─────────────────────────────────│
                                    │ Suggested order: 1,250 units      │
                                    │ Place order: NOW (6 wks late)     │
                                    │ Why: (19 lead + 10 safety + 13    │
                                    │ cover) × 42/wk − stock − on order │
                                    │ Expected out of stock: 12 wks     │
                                    │ Sales at risk: 37K                │
                                    │      [Add to order]               │
                                    └──────────────────────────────────┘
```

- **Left:** list of vendors, worst first (most urgent items, then sales at risk). Has a search box. A coloured dot shows the vendor's health: red (urgent), amber (order soon), grey (ok).
- **Middle:** the selected vendor's items. Fast sellers are marked ★. Each row shows a small sales bar, units sold per week, cover, and the action: **ORDER NOW**, **order by <date>**, **ok**, or **liquidate**.
- **Side panel (item detail):** yearly sales chart 2023–2026 plus the 2027 forecast in green, and the suggestion with a plain-language "why".
- **Generate order:** builds a draft order for the vendor from the suggested items. Quantities can be edited. It exports to Excel and is saved as **On order** with an expected arrival date.

## 6. Rules (agreed with the owner)

All of these are editable in **Settings**.

**Stock cover**
- **Spot cover (weeks)** = stock value at cost ÷ this month's sales cost per week.
- **Forward cover (weeks)** = stock value at cost ÷ (90-day sales cost ÷ 12.86).
- Kept from version 1 and shown in the item panel.

**Demand forecast: yearly trend only** (owner's choice)
- **Annualised 2026 qty** = Qty'26 ÷ (days elapsed in 2026 ÷ 365). The "data as of" date is in Settings.
- **Growth** = last year's growth, repeated for next year (owner's choice, 7 Dec 2026): 2026 (annualised) ÷ 2025 − 1. Example: 1,057 → 2,005 is +89.7% (about +90%), so 2027 = 2,005 × 1.897 ≈ 3,803. Earlier years (2023, 2024) are shown on the chart with their own year-on-year change, but don't change the forecast. If 2025 or 2026 had no sales, growth is 0%.
  - Limited to −50% … +100% so that one odd year can't explode the number.
  - Items with only one year of sales get 0% growth.
- **Forecast 2027 qty** = annualised 2026 × (1 + growth).
- **Weekly demand** = forecast 2027 ÷ 52.

**Lead time per vendor country** (owner's choice)

| Country | PI | Production | Transit | Port → warehouse | Total (worst case) |
|---|---|---|---|---|---|
| China | 2 | 10 | 6 | 1 | **19 weeks** |
| India | 2 | 10 | 4 | 1 | **17 weeks** |
| Turkey | 2 | 10 | 4 | 1 | **17 weeks** |
| Local / other | — | — | — | — | set by user |

- The vendor's country is set once per vendor in Settings.
- Until it is set, the vendor counts as China (19 weeks, the safest).

**Order quantity: lead time + safety + order cover** (owner's choice)
- **Target stock** = weekly demand × (lead time + safety weeks + order cover weeks).
  - Safety weeks default to 10, the owner's "minimum 10 weeks cover".
  - Order cover defaults to **13 weeks**, about four orders a year per item. Without it, an item reaching its order date would be told to order 0.
- **Suggested order qty** = target stock − stock qty − open on-order qty. Rounded up; nothing is suggested if the result is ≤ 0.

**When to order**
- **Weeks of stock left** = (stock qty + on-order qty) ÷ weekly demand.
- **Last order date** = data date + (weeks of stock left − lead time − safety weeks).
- If that date is in the past → **ORDER NOW**, showing how many weeks late it is.

**Sales at risk**
- **Weeks out of stock** = max(0, lead time − weeks of stock left), counting an order placed today.
  - An open order only helps from its ETA. Weeks without stock before it arrives still count, because ordering again can't save them.
- **Sales at risk** = weeks out of stock × weekly demand × average selling price (Sales'26 ÷ Qty'26).

**Open to buy (OTB) and markdown** (owner's choice, 8 Dec 2026)
- **OTB qty** = planned sales for the next 26 weeks + closing stock (safety weeks of sales) − stock − on order. It can be negative: more is in stock or on order than will be needed.
- **OTB at cost** = OTB qty × unit cost. Totals (per vendor and overall) add up only the items that still need buying (OTB > 0).
- **Markdown qty** = the excess when OTB is negative, but only units in stock (not still on order). The 10% markdown gives away markdown qty × average selling price × 10%.
- The OTB weeks (26) and markdown % (10) are editable in Settings.

**Sell-through** = units sold in 2026 ÷ (units sold in 2026 + units in stock); negative stock counts as 0. High 70%+, medium 30–70%, low under 30%. A vendor's sell-through is its total sold ÷ (total sold + total stock).

**Fast sellers (★)**
- The top 20% of the vendor's items by weekly demand, among items that sold in the last 90 days.

**Liquidate**
- Stock on hand, but no sales in the last 90 days.

**Open orders: entered in the app** (owner's choice)
- A generated order is saved as **On order**, with ETA = order date + lead time.
- It counts as stock in cover, last order date and suggested qty until the user marks it **Received**. For sales at risk it counts only from its ETA.
- It is stored in the browser for now.

## 7. Data

- **Input:** the commercial Excel export, one row per item. It has these columns:
  - Item Code, Item, Vendor
  - Qty'23–'26, Sales'26
  - STK Qty, Unit Cost, Stock Value
  - Sales Cost MTD, Average Sales Cost 90 Days
- **Multi-brand export (issue #34)**, the default from Dec 2026:
  - **Item sheet:** Item Code, Item, Qty'YTD, Sales YTD, STK Qty, Unit Cost, TOT GP %, Stock Value, Qty'25–'23, Purchase Qty / Value 26, COGS 26, Vendor, Item Group, Item Department, Item Class, Brand, VPN, Purchase 25.
  - **Brand × month sheet:** 2026 sales value, qty, GP % and ASP per brand per month.
  - 2026 runs to the data date (10 Dec 2026); 2023–2025 are full years.
  - **VPN** is the collection. When it is "-", the collection comes from the item name.
  - This file has no "90 days" or "MTD" sales columns, so they are estimated for each item. The estimate is the item's COGS 26 × the share of its brand's 2026 units sold in the last 90 days, or this month, according to the brand × month sheet. A brand without a month pattern is assumed to sell evenly over the year.
  - When Unit Cost is "-", it is worked out as Stock Value ÷ STK Qty.
- **Brand filter:** a Brand picker in the top bar narrows every page to one brand. Open orders always show every brand.
- The file is read in the browser. On your own machine (issue #38, see [shared-database.md](shared-database.md)) it is saved in a shared SQLite database, `data/app.db`: a full copy for the commercial team and a copy without costs, sales values, GP or vendor names for store users. On Vercel there is no shared database (its disk is not kept), so the file is kept in each browser's `localStorage`, in a compact form, as before.
- **Logins and roles (issue #38):** email and password, added with `npm run add-user`. **Commercial** sees every page and uploads the file; **store** users see only the Store demand page. The API routes in `app/api` check every request. Settings, open orders and order drafts are shared by the commercial team; each change is applied to the latest saved version, and nothing is saved if that version can't be loaded.
- The real company file is never committed. For local demos it lives in `public/demo/`, which git ignores.

## 8. Out of scope for this MVP

- Finance & Shipping view: shipment arrival dates, cash-flow plan, shipment volume consolidation.
- Vendor portal: vendors uploading invoices and packing lists.
- Logins and the shared database on the live (Vercel) site: for now they run only on your own machine.
- Sending orders to vendors by email or connecting to the ERP. The order is exported as an Excel file only.
- Monthly or seasonal forecasting. Not possible until the export has monthly sales.
- Minimum order quantity and carton rounding. Not in the data yet.

## 9. What "done" looks like (demo)

1. Open the app. The vendor list shows the worst vendors at the top, and the KPI tiles show total sales at risk.
2. Click the top vendor. Its fast sellers are listed, with the out-of-stock and ORDER NOW items first.
3. Click an item. The side panel shows the 2023–2027 chart and "Order 1,250 units now — 6 weeks late, 37K sales at risk".
4. Click **Generate order**. An Excel file for that vendor downloads, and the items now show "On order, ETA <date>".

## 10. Open points / risks

- **New items:** "yearly trend only" under-forecasts items launched during 2026. For example, an item launched in October looks like it sells a whole year's worth slowly. Proposed fix: if an item had no sales in 2025, use the 90-day rate instead. Owner to confirm.
- **Data date:** Qty'26 is year-to-date. The app needs the export date to annualise it correctly. It defaults to the upload date and can be edited.
- **Negative stock:** some items have negative stock quantities. These are treated as 0 and flagged for a stock check.
