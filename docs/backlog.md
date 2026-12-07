# Backlog: Supply Chain Manager view

> Built from [spec.md](spec.md). Each item below is written in the same shape as a GitHub issue (user story, acceptance criteria, out of scope), so it can be copied into an issue as-is.
>
> **Priority:** P1 = needed for the demo, P2 = next, P3 = later.
> **Size:** S = under 1 hour, M = 1–3 hours, L = half a day.
> **User:** "manager" = the Supply Chain Manager.

## Build order at a glance

| # | Title | Epic | Priority | Size | Depends on |
|---|---|---|---|---|---|
| 1 | Forecast & order engine | A. Engine | P1 | M | — |
| 2 | Settings: vendor country, lead time, safety weeks, data date | A. Engine | P1 | M | 1 |
| 3 | Manager home: KPI tiles + vendor list | B. Vendor view | P1 | M | 1 |
| 4 | Vendor page: top-selling items ranked by urgency | B. Vendor view | P1 | M | 3 |
| 5 | Item side panel with yearly sales chart | C. Item detail | P1 | M | 4 |
| 6 | Order suggestion with "why" in the item panel | C. Item detail | P1 | S | 1, 5 |
| 7 | Generate order for a vendor (draft + Excel export) | D. Orders | P1 | L | 6 |
| 8 | Open orders: on-order list, ETA, mark received | D. Orders | P2 | M | 7 |
| 9 | Fast sellers study across all vendors | E. Insights | P2 | M | 4 |
| 10 | Liquidation list | E. Insights | P2 | S | 3 |
| 11 | New-item forecast rule (launched in 2026) | A. Engine | P2 | S | 1 |
| 12 | Data quality warnings | A. Engine | P3 | S | 1 |
| 13 | Retire the version-1 table dashboard | B. Vendor view | P1 | S | 4 |

---

## Epic A: Engine (calculations)

### 1. Forecast & order engine
**User story:** As a manager, I want every item to have a forecast, a suggested order quantity and a last order date, so that the screens can tell me what and when to order.

**Acceptance criteria**
- [ ] **Annualise 2026:** given an item with Qty'26 = 300 on data date 7 Dec 2026, annualised 2026 = 300 ÷ (341/365) ≈ 321.
- [ ] **Growth:** given Qty'25 = 150 and '26 annualised = 225, growth = last year's growth (2026 vs 2025) = +50%, repeated for 2027. Growth is limited to −50%…+100%. *(Changed 7 Dec 2026 at the owner's request; it was the compound growth since the first selling year.)*
- [ ] **One year of history:** given an item with sales in only one year, growth = 0%.
- [ ] **Forecast:** forecast 2027 = annualised 2026 × (1 + growth), and weekly demand = forecast ÷ 52.
- [ ] **Order quantity:** given weekly demand 10, lead time 19, safety 10, order cover 13, stock 50 and on order 0, suggested qty = 10 × 42 − 50 = 370.
- [ ] **Last order date:** in the same case, weeks left = 5, so last order date = data date + (5 − 29) weeks. That is in the past, so the action is "ORDER NOW" and it is 24 weeks late.
- [ ] **Order by a date:** given stock that covers 40 weeks, the action is "Order by <data date + 11 weeks>".
- [ ] **Sales at risk:** = max(0, 19 − weeks left) × weekly demand × average selling price (Sales'26 ÷ Qty'26).
- [ ] **Negative stock** counts as 0.
- [ ] **No demand:** items with no forecast demand get no order suggestion.
- [ ] **Liquidate:** items with stock but no 90-day sales are marked "Liquidate".
- [ ] All formulas live in one file (`lib/`), and a short comment on each explains it in plain words.

**Out of scope:** any screen; monthly or seasonal forecasting.

### 2. Settings: vendor country, lead time, safety weeks, data date
**User story:** As a manager, I want to set each vendor's country and the planning rules once, so that lead times and suggestions match reality.

**Acceptance criteria**
- [ ] A Settings page lists every vendor from the uploaded file, each with a country dropdown: China / India / Turkey / Local / Other.
- [ ] **Lead time defaults per country:**

  | Country | Weeks |
  |---|---|
  | China | 19 |
  | India | 17 |
  | Turkey | 17 |
  | Local | 2 |
  | Other | 19 |

  The total for each country can be edited.
- [ ] A vendor with no country set uses the China lead time and is shown as "country not set".
- [ ] Safety weeks (default 10), order cover weeks (default 13) and the "data as of" date (default: upload date) can be edited.
- [ ] Changes are saved in the browser and all numbers recalculate straight away.

**Out of scope:** per-item lead times; vendor contact details.

### 11. New-item forecast rule
**User story:** As a manager, I want items launched this year to be forecast from their recent selling rate, so that new hits are not under-ordered.

**Acceptance criteria**
- [ ] Given an item with Qty'25 = 0, Qty'24 = 0 and 90-day sales > 0, weekly demand = (90-day sales cost ÷ unit cost) ÷ 12.86.
- [ ] The item panel labels the forecast "based on last 90 days (new item)".
- [ ] This rule can be turned off in Settings.

**Out of scope:** forecasting items with no sales at all.

### 12. Data quality warnings
**User story:** As a manager, I want to see which rows have odd data, so that I trust the suggestions.

**Acceptance criteria**
- [ ] After upload, a banner shows counts of:
  - negative stock quantities
  - missing unit cost
  - rows with no vendor
- [ ] Clicking the banner lists those items.

**Out of scope:** fixing the data in the app.

---

## Epic B: Vendor view

### 3. Manager home: KPI tiles + vendor list
**User story:** As a manager, I want to see at a glance which vendors need action, so that I start with the most urgent supplier.

**Acceptance criteria**
- [ ] **Four KPI tiles:**
  - Sales at risk (total)
  - Out of stock, still selling (items)
  - Order now (items past last order date)
  - Suggested order value at cost
- [ ] **Vendor list on the left,** sorted by urgent items, then by sales at risk. Each vendor shows:
  - a coloured dot: red = urgent, amber = order within 4 weeks, grey = ok
  - its urgent count
- [ ] A search box filters the vendor list by name.
- [ ] Clicking a vendor opens its page (issue 4) without a full page reload.
- [ ] The Excel upload still works from the header, and the data date is shown.

**Out of scope:** charts on the home page.

### 4. Vendor page: top-selling items ranked by urgency
**User story:** As a manager, I want to see a vendor's items with the most urgent first, so that I know exactly what to order from them.

**Acceptance criteria**
- [ ] **Header:** vendor name, country, lead time, urgent count, sales at risk, and a "Generate order" button.
- [ ] **Item order:**
  1. ORDER NOW (most sales at risk first)
  2. Order by date (soonest first)
  3. ok
  4. liquidate
- [ ] **Each row shows:**
  - ★ if it is a fast seller (top 20% by weekly demand)
  - item name
  - units per week, with a small bar
  - weeks of cover
  - the action badge
- [ ] Filter chips: "Fast sellers only", "Needs action", "All".
- [ ] Clicking a row opens the item side panel (issue 5).

**Out of scope:** editing item data.

### 13. Retire the version-1 table dashboard
**User story:** As a manager, I want one clear view, so that I'm not confused by two dashboards.

**Acceptance criteria**
- [ ] The home page is the manager view from issues 3 and 4.
- [ ] The full sortable item table and CSV export move behind an "All items" link, or are removed if the owner prefers.
- [ ] Spot and forward cover still show in the item panel.

**Out of scope:** —

---

## Epic C: Item detail

### 5. Item side panel with yearly sales chart
**User story:** As a manager, I want to open an item and see its sales history, so that I understand if it is growing or falling.

**Acceptance criteria**
- [ ] A side panel opens over the vendor page and closes with ✕ or Esc.
- [ ] A bar chart shows units sold for 2023, 2024, 2025 and 2026, plus 2027 forecast in green with a "forecast" label.
- [ ] Bars show their value on hover. 2026 is labelled "annualised" (the year is not over).
- [ ] **Facts shown below the chart:**
  - stock qty
  - on-order qty
  - weekly demand
  - spot cover
  - forward cover
  - average selling price
- [ ] No new chart library: the chart is drawn with plain SVG.

**Out of scope:** monthly chart (no monthly data).

### 6. Order suggestion with "why" in the item panel
**User story:** As a manager, I want the system to tell me how much to order and when, with the reason, so that I can trust and act on it.

**Acceptance criteria**
- [ ] The panel shows "Suggested order: N units (value at cost)" and "Place order: NOW (X weeks late)" or "by <date>".
- [ ] **A "Why" line shows the formula with this item's numbers,** for example: "19 wks lead + 10 wks safety + 13 wks order cover = 42 wks × 42/wk = 1,764 − 0 stock − 0 on order = 1,764".
- [ ] For ORDER NOW items, it shows the expected weeks out of stock and the sales at risk.
- [ ] An "Add to order" button adds the item to the vendor's draft order (issue 7).

**Out of scope:** automatic ordering.

---

## Epic D: Orders

### 7. Generate order for a vendor
**User story:** As a manager, I want to generate a draft order for a vendor from the suggestions, so that I can send it to the supplier quickly.

**Acceptance criteria**
- [ ] "Generate order" on the vendor page opens a draft. It is pre-filled with every ORDER NOW item, plus items whose order date falls within the next 4 weeks.
- [ ] **Each line shows:** item code, name, suggested qty (editable), unit cost, and line value. A total value at cost is shown.
- [ ] Lines can be removed and items added.
- [ ] **"Export Excel" downloads one `.xlsx`:**
  - file name: vendor name + date
  - columns: Item Code, Item, Qty, Unit Cost, Value
- [ ] **"Confirm order"** saves the order as On order, with ETA = today + the vendor's lead time.

**Out of scope:** emailing the vendor; PI approval workflow; MOQ and carton rounding.

### 8. Open orders
**User story:** As a manager, I want to see what is already on order and mark it received, so that I don't order the same thing twice.

**Acceptance criteria**
- [ ] An "Open orders" page lists confirmed orders: vendor, date, ETA, lines, and value.
- [ ] On-order quantities are counted in cover, last order date and suggested qty, until marked received.
- [ ] Items with an open order show "On order, ETA <date>" on the vendor page.
- [ ] "Mark received" removes the quantity from on order. The next Excel upload then shows it in stock.
- [ ] Orders past their ETA and not received are highlighted.

**Out of scope:** partial receipts; shipment tracking (Finance & Shipping view).

---

## Epic E: Insights

### 9. Fast sellers study
**User story:** As a manager, I want to study the fastest-selling items across all vendors, so that I can spot winners and protect their stock.

**Acceptance criteria**
- [ ] A "Fast sellers" page lists the top 50 items by weekly demand, across all vendors.
- [ ] **Each item shows:**
  - growth % (2025 → 2026)
  - sell-through % (= Qty'26 ÷ (Qty'26 + stock qty))
  - weeks of cover
  - action badge
- [ ] Clicking an item opens the same side panel.
- [ ] The list can be filtered by vendor.

**Out of scope:** category or brand breakdowns (not in the export).

### 10. Liquidation list
**User story:** As a manager, I want a list of items with stock but no sales, so that I can free up cash.

**Acceptance criteria**
- [ ] A "Liquidate" list is sorted by stock value at cost, highest first.
- [ ] It shows qty, value, last year with sales, and vendor, plus a total value.
- [ ] Export to Excel.

**Out of scope:** markdown pricing suggestions.

---

## Later (not yet planned)
- **Finance & Shipping view:** shipment arrival dates, order value for cash-flow planning, and shipment volume to consolidate containers.
- **Vendor portal:** vendors upload invoice and packing list (Excel/PDF) against an order.
- **Monthly sales** in the export, which would allow seasonal forecasts (Ramadan, Hajj, summer).
- **MOQ and carton size** per item, to round order quantities.
- **Shared data (Supabase) and logins,** so the team sees the same open orders.
