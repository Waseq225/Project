Start off with loading all csv files.

#### Customers

- For customers (and the other dataframes), check for duplicates and null value. Remove duplicates and deal with null values by either imputation, unknown or removing the data
- Analyse customers data. 'city', 'email' and 'age_group' contain 2%, 3% and 9% null values respectively. Fill the null values with unknown given they are categoraical variable. 
- 'first_name' and 'last_name' title should start as capital and change if otherwise.
- 'signup_date' consistnent format dd/mm/yy (Make sure the other dataframe follow suit)
- Check 'state' variable. Map each state to its specific state code for consistency.

#### Marketing Spend
- No inconsistency found thus far. No practical use yet

#### Orders and Order Item
- 'unit_price' from Order_item had 111 null values. Replaced the values with the median since it was negatively skewed data.
- 