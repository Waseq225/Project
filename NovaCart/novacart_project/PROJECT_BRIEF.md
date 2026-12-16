# NovaCart: E-commerce Profitability Analysis (Practice Project)

## The scenario
NovaCart is an Australian online retailer selling Electronics, Home & Kitchen, Fashion, Beauty & Health, Sports & Outdoors and Toys & Games. Orders run from **Jan 2024 to Dec 2025**; all amounts are in **AUD**.

You've just joined as a data analyst. The CEO says:

> "Revenue grew strongly in 2025, but I don't feel like we're getting richer at the same pace. Where are we actually making money, where are we losing it, and what should we change in 2026?"

## Your business questions
1. **Growth & seasonality:** How did revenue, orders and AOV trend by month? How big is the Black Friday / Christmas effect?
2. **Profitability:** Which categories and subcategories make real profit after product cost *and* refunds? Is any sales volume actually unprofitable?
3. **Discounts:** Which promo codes drive sales, and which ones destroy margin?
4. **Returns:** Which products, reasons and customer segments drive returns? What does it cost?
5. **Customers:** How concentrated is revenue (Pareto)? What does repeat purchase look like? Build a simple RFM segmentation.
6. **Acquisition channels:** Which channels bring valuable customers once you compare lifetime profit to marketing spend?
7. **Delivery / operations:** Do delivery times differ by state or season, and does slow delivery relate to returns?
8. **Recommendations:** 3-5 concrete, quantified actions for 2026.

## Files (`/data`)
| File | Grain | Rows (raw) |
|---|---|---|
| `customers.csv` | one row per customer | ~4,570 |
| `products.csv` | one row per product | ~136 |
| `orders.csv` | one row per order | ~16,950 |
| `order_items.csv` | one row per product line in an order | ~27,800 |
| `returns.csv` | one row per returned order line | ~2,250 |
| `marketing_spend.csv` | monthly spend per paid channel | ~118 |

### Relationships
```
customers 1─∞ orders 1─∞ order_items ∞─1 products
                              1─0..1 returns
marketing_spend  (joins to customers on channel + signup month)
```

## Data dictionary
**customers**: `customer_id`, `first_name`, `last_name`, `email`, `signup_date`, `state` (Australian state/territory), `city`, `age_group`, `acquisition_channel`

**products**: `product_id`, `product_name`, `category`, `subcategory`, `unit_cost` (what NovaCart pays), `list_price` (current price), `supplier`

**orders**: `order_id`, `customer_id`, `order_date`, `order_status` (Delivered / Shipped / Processing / Cancelled), `payment_method`, `device`, `shipping_method`, `shipping_cost` (charged to customer), `discount_code`, `discount_pct` (applies to all items in the order), `ship_date`, `delivery_date`

**order_items**: `order_item_id`, `order_id`, `product_id`, `quantity`, `unit_price` (price actually listed at time of sale, before the order-level discount)

**returns**: `return_id`, `order_item_id`, `return_date`, `return_reason`, `refund_amount`

**marketing_spend**: `month`, `channel`, `spend` (Organic Search has no spend)

## Useful definitions (so your numbers are consistent)
- **Line revenue** = `quantity × unit_price × (1 − discount_pct/100)`
- **Line cost** = `quantity × unit_cost`
- **Gross profit** = revenue − cost
- **Net profit (your choice, state it in the README)** = gross profit − refunds (− marketing spend at channel level)
- Exclude **Cancelled** orders from revenue. Decide how to treat Shipped/Processing and document it.
- Dates in the raw files are a mix of formats. Treat `dd/mm/yyyy` as day-first (Australian).

## Data quality
The data is intentionally messy, like a real extract. Expect to find and fix things like duplicates, inconsistent labels, mixed date formats, missing values, impossible values and broken keys. **Keep a cleaning log** of every issue, how you found it, and what you did (this is README gold). A hidden answer key is in `ANSWER_KEY.md`; don't open it until you're done.

## Suggested workflow
1. **Profile** the raw data (row counts, nulls, distinct values, min/max).
2. **Clean** in SQL (staging tables → cleaned tables/views) *or* Excel/Power Query. Save the script/steps.
3. **Model**: join into an analysis-ready fact table (one row per order line) plus dimensions.
4. **Analyse**: answer the eight questions with queries/pivots.
5. **Dashboard** in Power BI or Tableau (suggested pages below).
6. **Document** in the README and push to GitHub.

## Dashboard ideas
- **Executive overview:** revenue, gross profit, net profit, orders, AOV, return rate, monthly trend with YoY.
- **Product & margin:** category/subcategory profit, discount impact, Black Friday vs normal weeks.
- **Customers & channels:** repeat rate, revenue concentration, channel profit vs spend (ROI), RFM segments.
- **Operations & returns:** delivery days by state, return rate by subcategory, return reasons.

## Suggested repo structure
```
novacart-analysis/
├── data/raw/            # the CSVs as provided
├── data/clean/          # exported cleaned tables
├── sql/                 # 01_staging.sql, 02_cleaning.sql, 03_analysis.sql
├── dashboard/           # .pbix / .twbx + screenshots
├── docs/cleaning_log.md
└── README.md            # problem, approach, key insights, recommendations
```
