# NovaCart E-commerce Profitability Analysis

An end-to-end data analysis project: cleaning messy e-commerce data in **Python (pandas)**, analysing profitability, returns, customers, acquisition channels and delivery, and presenting the findings in an interactive **Tableau** dashboard.

> **Dashboard:** [View on Tableau Public](https://public.tableau.com/views/NewWork_17979107337490/Dashboard1?:language=en-US&:sid=&:redirect=auth&:display_count=n&:origin=viz_share_link) (Still Optimizing)
>
> ![Executive overview](dashboard/Dashboard 1.png)

> **Note on the data:** NovaCart is a fictional Australian online retailer. The dataset is **synthetic**, generated for practice, so the findings describe this dataset and not a real company.

---

## Table of contents
1. [Business problem](#business-problem)
2. [Dataset](#dataset)
3. [Tools](#tools)
4. [Approach](#approach)
5. [Data cleaning](#data-cleaning)
6. [Metric definitions and assumptions](#metric-definitions-and-assumptions)
7. [Dashboard](#dashboard)
8. [Key insights](#key-insights)
9. [Recommendations](#recommendations)
10. [Limitations](#limitations)
11. [Repository structure](#repository-structure)
12. [How to reproduce](#how-to-reproduce)

---

## Business problem

NovaCart's CEO reports that revenue grew strongly in 2025, but profit hasn't kept pace. The questions this project answers:

1. How did revenue, orders and average order value trend, and how strong is seasonality?
2. Which categories and subcategories earn real profit after product cost and refunds?
3. Which discount codes drive sales, and which destroy margin?
4. Which products, reasons and customer segments drive returns, and what do they cost?
5. How concentrated is customer value, and what does repeat purchasing look like?
6. Which acquisition channels deliver profitable customers once marketing spend is included?
7. How does delivery performance vary by state and season, and does it relate to returns?
8. What should the business change in 2026?

## Dataset

Six CSV files covering **January 2024 to December 2025** (all amounts in AUD).

| Table | Grain | Raw rows |
|---|---|---|
| `customers` | one row per customer | ~4,570 |
| `products` | one row per product | ~136 |
| `orders` | one row per order | ~16,950 |
| `order_items` | one row per product line in an order | ~27,830 |
| `returns` | one row per returned order line | ~2,250 |
| `marketing_spend` | monthly spend per paid channel | ~118 |

Relationships: `customers` → `orders` → `order_items` → `products` / `returns`. `marketing_spend` relates to customers through acquisition channel.

## Tools

- **Python** (pandas, matplotlib, seaborn) in Jupyter for profiling and cleaning
- **Tableau** for data modelling and the dashboard
- **Git / GitHub** for version control and documentation

## Approach

1. **Profile** the raw data (nulls, duplicates, distinct values, ranges).
2. **Clean** each table and record every decision in a cleaning log inside the **analysis.ipynb** file with comments and markdown. 
3. **Validate** with assertions (unique keys, valid foreign keys, expected category sets, no unparsed dates) and save the clean csv for the modelling.
4. **Model** the clean tables in Tableau as relationships rather than joins, to avoid duplicating order-level values.
5. **Analyse and visualise** each business question in a dedicated dashboard.

## Data cleaning

The raw data contained realistic quality problems. Each issue, its size, and the decision taken:

| Table | Issue | Count | Action |
|---|---|---|---|
| customers | Exact duplicate rows | 70 | Removed |
| customers | State written many ways (`nsw`, `New South Wales`, `N.S.W`, `Victora`...) | ~12% of rows | Mapped to the 8 valid state codes |
| customers | Names with stray whitespace and inconsistent casing | ~12% | Trimmed, title-cased |
| customers | `signup_date` in 3 formats | ~17% non-ISO | Parsed each format explicitly (day-first for `dd/mm/yyyy`) with an assertion for failed parses |
| customers | Missing email, age group, city | ~3%, ~9%, ~2% | Filled with `Unknown` (city was **not** imputed with the mode, which would have placed customers in the wrong state) |
| products | Duplicate rows | 4 | Removed |
| products | Category label variants | ~15% | Mapped to 6 categories |
| products | `list_price = 0` on one product | 1 | Recovered from the product's own order lines |
| products | Missing `unit_cost` | 6 | <!-- TODO: state your decision (excluded from margin analysis / estimated) and the share of revenue affected (~2.75%) --> |
| orders | Duplicate rows | 130 | Removed |
| orders | Status and payment-method variants | ~8%, ~12% | Standardised to 4 statuses and 5 payment methods |
| orders | Order, ship and delivery dates in mixed formats | ~17% | Parsed each format explicitly |
| orders | `discount_pct` stored as text like `"25%"` | 397 | Stripped `%`, converted to numeric |
| orders | `discount_code` case variants | ~5% | Upper-cased |
| orders | Blank `customer_id` | 168 | Labelled `GuestID` (guest checkout) |
| orders | `customer_id` not found in customers | 39 | Kept for revenue, flagged `customer_status = unmatched`, excluded from customer-level analysis |
| orders | Missing `shipping_cost` | 336 | <!-- TODO: state your decision (left null and excluded from shipping analysis / rebuilt from the shipping rules) --> |
| order_items | Duplicate rows | 90 | Removed |
| order_items | Negative quantity | 35 | Converted to absolute value (assumed sign-entry errors) |
| order_items | Zero quantity | 8 | Removed |
| order_items | Unit price entered ~100x too high | 12 | Divided by 100 |
| order_items | Missing `unit_price` | 111 | Filled from the product's list price |
| order_items | `product_id` not in products | 15 lines | Kept, flagged `product_known = False`, excluded from product and margin analysis |
| returns | Duplicate rows | 25 | Removed |
| returns | Reason casing variants; missing reasons | ~10%; 67 | Standardised to 6 reasons plus `Unknown` |
| returns | Refund far above the item's value | 20 | Capped at the line value |
| marketing_spend | Channel name variants (`paid_search` vs `Paid Search`) | ~8% | Standardised |
| marketing_spend | Missing months for Paid Search (Aug 2025) and Referral (Nov 2024) | 2 | Left as gaps (not filled with 0) and noted on the dashboard |

Full code: [`analysis.ipynb`](analysis.ipynb)

## Metric definitions and assumptions

- **Revenue** = `quantity × unit_price × (1 − discount_pct / 100)`, excluding cancelled orders. Shipping charges are excluded.
- **Gross profit** = revenue − (`quantity × unit_cost`)
- **Net profit** = gross profit − refunds (before shipping and marketing costs)
- **Return rate** = returned order lines ÷ delivered order lines
- **Channel ROI** = (net profit − marketing spend) ÷ marketing spend, calculated over the full period
- **Customer value metrics** exclude guest and unmatched customers
- **Year filters** use **Order Date**. Refund timing uses **Return Date**. Cohorts use **Signup Date**.
- Orders still shipped or processing at year end are <!-- TODO: how to treat them -->.

## Dashboard

Interactive Tableau dashboard with four pages:

| Page | Questions | Contents |
|---|---|---|
| **Executive overview** | 1, 3 | KPI tiles, monthly revenue and margin trend (YoY), discount-code performance |
| **Products and returns** | 2, 4 | Margin by category and subcategory, revenue vs margin scatter, return-rate heat map by reason |
| **Customers and channels** | 5, 6 | Revenue Pareto, repeat vs one-time customers, cohort retention, RFM segments, channel scorecard and ROI |
| **Operations** | 7 | Delivery days by state and season, delivery time vs returns |

![Products and returns](dashboard/screenshots/02_products_returns.png) <!-- TODOL Create the appropriate dashboard. -->
![Customers and channels](dashboard/screenshots/03_customers_channels.png) <!-- TODOL Create the appropriate dashboard. -->
![Operations](dashboard/screenshots/04_operations.png) <!-- TODOL Create the appropriate dashboard. -->

## Key insights

<!-- Replace each [XX] with the figure from YOUR dashboard and confirm the direction of each finding before publishing. -->

1. **Growth and seasonality:** Revenue grew [XX]% from 2024 to 2025, with sharp peaks in Black Friday week and December.
2. **Profitability:** Electronics generates [XX]% of revenue but has the thinnest margin ([XX]% net), so growth is concentrated in the least profitable category. Beauty & Health and Fashion carry the profit.
3. **Discounts:** The Black Friday code lifts volume but cuts net margin to [XX]% versus [XX]% in other weeks, with electronics sold at a loss.
4. **Returns:** Overall return rate is [XX]%, concentrated in [subcategory] ([XX]%), mostly for [reason]. Refunds cost $[XX], or [XX]% of revenue.
5. **Customers:** The top 20% of customers produce [XX]% of revenue, and [XX]% of signups never purchased.
6. **Channels:** Email and Referral return the most per marketing dollar. Social Media has a channel ROI of [XX], with the lowest repeat rate.
7. **Delivery:** Remote states (WA, NT, TAS) average [XX] days versus [XX] in NSW/VIC, with a December slowdown.

## Recommendations

<!-- Edit to match your own findings. -->

1. **Protect margin on electronics:** exclude low-margin electronics from storewide promotions and use category-specific discounts.
2. **Rebalance marketing spend:** reduce Social Media spend or renegotiate influencer terms, and shift budget toward Email and Referral.
3. **Reduce returns:** improve size and fit guidance for shoes and activewear, and investigate defective-product suppliers.
4. **Fix regional fulfilment:** improve WA/NT/TAS delivery and publish realistic Christmas cut-off dates.
5. **Re-engage never-purchased signups** with an onboarding email flow.

## Limitations

- The dataset is synthetic, so the patterns are illustrative and not evidence about any real business.
- Net profit excludes shipping revenue and cost, payment fees and overheads.
- Channel ROI covers all periods together and relies on the channel-level link between customers and spend.
- Imputation and exclusion choices (listed in the cleaning table) affect totals slightly.

## Repository structure

```
novacart-analysis/
├── data/
│   ├── raw/                     # original CSVs as provided
│   └── clean/                   # cleaned tables exported from the notebook
├── analysis.ipynb               # profiling, cleaning, validation
├── dashboard/
│   ├── to be made # Tableau packaged workbook
│   └── screenshots/ to download
└── README.md
```

## How to reproduce

1. Clone the repository and install the requirements: `pip install pandas matplotlib seaborn jupyter`
2. Put the raw CSVs in `data/raw/` (update the paths in the notebook if needed).
3. Run `analysis.ipynb` top to bottom. The clean tables are written to `data/clean/`.
4. Open `dashboard/novacart_dashboard.twbx` in Tableau, or view the published version using the link at the top.

## Author

**[Your name]** · [LinkedIn](YOUR_LINKEDIN_URL) · [Email](mailto:YOUR_EMAIL)
