-- Staging tables: all text on purpose, because the raw data is dirty.
-- Load the CSVs into these first, then clean into typed tables.
-- (Syntax is PostgreSQL-flavoured; adjust types for MySQL / SQL Server / SQLite.)

CREATE TABLE stg_customers (
  customer_id text, first_name text, last_name text, email text,
  signup_date text, state text, city text, age_group text, acquisition_channel text
);
CREATE TABLE stg_products (
  product_id text, product_name text, category text, subcategory text,
  unit_cost text, list_price text, supplier text
);
CREATE TABLE stg_orders (
  order_id text, customer_id text, order_date text, order_status text, payment_method text,
  device text, shipping_method text, shipping_cost text, discount_code text, discount_pct text,
  ship_date text, delivery_date text
);
CREATE TABLE stg_order_items (
  order_item_id text, order_id text, product_id text, quantity text, unit_price text
);
CREATE TABLE stg_returns (
  return_id text, order_item_id text, return_date text, return_reason text, refund_amount text
);
CREATE TABLE stg_marketing_spend (
  month text, channel text, spend text
);
