# ANSWER KEY (spoilers: finish your own analysis first!)

## Data quality issues planted in the raw files
| File | Issue | Approx. count |
|---|---|---|
| customers | Exact duplicate rows | 70 |
| customers | `state` in many forms (NSW, nsw, `N.S.W`, `New South Wales`, `Victora`, trailing spaces, `QLD.`) | ~12% of rows |
| customers | Names with stray spaces / odd casing | ~12% |
| customers | Missing email / age_group / city | ~3% / ~9% / ~2% |
| customers | `signup_date` in 3 formats (`yyyy-mm-dd`, `dd/mm/yyyy`, `d Mon yyyy`) | ~17% non-ISO |
| products | Category label variants (`electronics`, `Home&Kitchen`, `Beauty and Health`, trailing spaces) | ~15% |
| products | Missing `unit_cost` (6), `list_price = 0` (1), duplicate rows (4) | |
| orders | Exact duplicate rows (same `order_id` twice) | 130 |
| orders | `order_status` casing / trailing-space variants | ~8% |
| orders | `payment_method` variants (`CC`, `credit card`, `Paypal`, `After Pay`, `ApplePay`) | ~12% |
| orders | `order_date` in 3 formats | ~17% non-ISO |
| orders | `discount_pct` stored as text like `"25%"`; `discount_code` sometimes lowercase | ~10% / ~5% |
| orders | Orphan `customer_id` (not in customers), e.g. C9xxx | 40 |
| orders | Blank `customer_id` (treat as guest checkout, decide how to handle), blank `shipping_cost`, blank `device` | ~1% / ~2% / ~3% |
| order_items | Exact duplicate rows | 90 |
| order_items | Negative quantity (35) and zero quantity (8) | 43 |
| order_items | `unit_price` ×100 data-entry errors (small items showing thousands of dollars) | 12 |
| order_items | Orphan `product_id` (P09xx), a few missing prices | 15 / ~110 |
| returns | Duplicate rows (25), reason casing variants, missing reasons (~3%) | |
| returns | `refund_amount` roughly 2-3× the item's value | 20 |
| returns | Mixed date formats | ~10% |
| marketing_spend | Channel names like `paid_search` vs `Paid Search`; 2 missing channel-months | |

Judgement calls to document: unit_price ×100 (fix vs. exclude?), zero/negative quantities (exclude or treat as returns?), guest/orphan customers, how to treat Shipped/Processing orders. There isn't one "right" answer; pick, justify, and note the impact.

## Insights built into the data (figures from the clean data, approximate)
1. **Growth is real but seasonal.** 2025 revenue ≈ **$2.73M vs $1.95M in 2024 (+39%)**. Net profit (revenue − cost − refunds, before shipping and marketing) ≈ $645K vs $431K. Black Friday week (24-30 Nov) and December spike; Nov 2025 ≈ $373K vs a ~$190-230K typical month.
2. **Electronics is the trap.** ~**47% of revenue** but only **~16% gross margin and ~8% after refunds**. Headphones are the worst (~3% net margin); Laptops & Tablets ~9%. Beauty & Health (~57%), Fashion (~41% after returns) and Home & Kitchen (~38%) carry the profit.
3. **Black Friday sells a lot and earns little.** The 25% code, stacked on thin electronics margins, gives ~**5% net margin in BF week vs ~24%** the rest of the year, and **electronics sold that week lose money (≈ −9%)**.
4. **Returns are concentrated.** Overall ~8% of lines are returned, but **Shoes ≈ 26%** (main reason "Wrong size/fit"), Activewear ≈ 17%, Outerwear ≈ 15%, Headphones ≈ 13% (faulty/defective). Customers acquired via **Affiliate** return ~**13%** vs ~8% for other channels. Refunds cost ≈ $350K, about 7% of revenue.
5. **Customer value is concentrated.** The top 20% of customers generate ~**63% of revenue**. ~31% of signed-up customers never ordered.
6. **Channels differ hugely once you look at profit vs spend.** Email (~9.5× return on spend) and Referral (~5×) are very efficient; Paid Search ~3.9×; Affiliate ~1.6×; **Social Media ~0.8× (loses money)**, with the lowest repeat rate (64%) and fewest orders per customer (1.9 vs 6.0 for Email). Social customers also lean on the 15% `INFLUENCER15` code.
7. **Delivery is a regional problem.** Average days to deliver: NSW/VIC ~5.1, QLD 5.8, SA 6.5, TAS 7.7, **WA 8.3, NT 9.3**. December averages ~7.9 days vs ~5.5 normally. Late deliveries show up as "Arrived too late" refunds. Remote states also pay a $5 shipping surcharge.
8. **Discounts:** WELCOME10 and LOYAL5 are used most often; BLACKFRIDAY is the most expensive per use. Standard shipping is free over $100 and Express over $250, so check whether basket size clusters just above those thresholds.

## Sample recommendations a strong write-up might land on
- Cap or exclude Electronics (esp. Laptops/Headphones) from storewide promos; protect margin with category-specific discounts.
- Reduce Social Media spend / renegotiate influencer terms, and shift budget towards Email and Referral.
- Fix size guidance and fit information for Shoes/Activewear; investigate defective headphone suppliers.
- Review Affiliate partner quality (return rates).
- Improve WA/NT/TAS fulfilment (regional warehouse or carrier change) and set realistic Christmas cut-off dates.
- Launch a re-engagement flow for the 31% of signups who never purchased.
