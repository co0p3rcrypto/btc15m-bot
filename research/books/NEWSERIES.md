# Diagnostic — newer 5-minute series (ANT, NVDA, ZEC), 17 Dec 2026 (no strategy, nothing traded)

Fetched with research/books/fetch-stock5.mjs: settled results, opens and closes for WXANT5M (from 8 Dec, 2311 windows), WXNVDA5M and WXZEC5M (from 11 Dec, 1364 each). All three trade 24/7 on Chainlink streams that move in every window. There were 0 ties, so a frozen feed is not exploitable. Each window's close equals the next window's strike exactly.

| series | windows | repeats previous direction | z | lag-1 return autocorrelation | YES rate | volume |
|---|---|---|---|---|---|---|
| ANT | 2311 | 47.8% | −2.08 | −0.034 | 50.5% | $24k |
| NVDA | 1364 | 51.5% | +1.11 | +0.006 | 49.2% | $14k |
| ZEC | 1364 | 48.5% | −1.11 | −0.038 | 48.1% | $10k |

ANT shows mild reversal (a 2.2-point edge on hit rate, only 8 days). Costs need roughly a 54% hit rate at ~50¢ asks, so no strategy is registered. Worth re-checking once ANT has a month of history.

## Macro/year-end cross-market scan (17 Dec 2026, live snapshot, no strategy)
* FEDCUT ("cut before 2027", 0.9¢) and FEDCUTS ("exactly 0 cuts", 99.9¢) agree.
* The SPX/NDX year-end buckets and SPXPOS can't be paired exactly, because the 2025 close isn't a bucket edge.
* CPIMAX is not monotonic ("above 5.5%" YES 6.2¢ > "above 5.0%" 2.9¢). But every NO ask on these ladders is $1.00 or missing, so no YES(lower) + NO(higher) floor can be bought. The same holds for U3MAX, GASMAX and WTIMAX.
* Nothing tradable.
