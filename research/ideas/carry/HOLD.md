# Fixed hedge test, 17 December 2026

Weekly rotation lost money in the broad carry screen. Test lower turnover with a fixed 50/50 BTC and ETH basket on Binance. History overlaps the earlier screen. This is exploratory. Freeze before evaluating this basket.

From 4 January 2021 UTC take 77 successive 28-day periods through 30 November 2026. Buy spot and short equal units of the matching USDT perpetual at the opening marks every period. Exit both at the next boundary. Include funding after entry through exit at reported marks, using preceding spot close if absent. Include actual change in futures versus spot basis. Charge 10 and 5 bp per side respectively plus 3 bp per fill. Double all costs separately. Reserve one dollar margin per dollar of spot. Report capital returns. Require both halves positive, later t above 2.4, 60% profitable later months, positive later after doubled costs and dropping two best months, and no futures high within 10% of exhausting margin. Check minimum sizes separately. This is a scale diagnostic only.

## Follow-up after seeing the first test

Retain the same hedge between periods and rebalance each leg to the original dollar exposure by trading only the difference in units at the boundary. Reset at the split, close at the end of each half. Keep the original tests, double fees and slippage on the actual turnover, add a Newey-West t check with three lags and a separate BTC and ETH attribution. Require both assets positive after doubled costs in the later half. This is a post-hoc cost study on reused history. Margin transfers, minimum orders, taxes and balance rounding remain outside the model.
