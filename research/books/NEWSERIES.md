# Diagnostic — newer 5-minute series (ANT, NVDA, ZEC), 17 Dec 2026 (no strategy, nothing traded)

Fetched with research/books/fetch-stock5.mjs: settled results, opens and closes for WXANT5M (from 8 Dec, 2311 windows), WXNVDA5M and WXZEC5M (from 11 Dec, 1364 each). All three trade 24/7 on Chainlink streams that move in every window. There were 0 ties, so a frozen feed is not exploitable. Each window's close equals the next window's strike exactly.

| series | windows | repeats previous direction | z | lag-1 return autocorrelation | YES rate | volume |
|---|---|---|---|---|---|---|
| ANT | 2311 | 47.8% | −2.08 | −0.034 | 50.5% | $24k |
| NVDA | 1364 | 51.5% | +1.11 | +0.006 | 49.2% | $14k |
| ZEC | 1364 | 48.5% | −1.11 | −0.038 | 48.1% | $10k |

ANT shows mild reversal (a 2.2-point edge on hit rate, only 8 days). Costs need roughly a 54% hit rate at ~50¢ asks, so no strategy is registered. Worth re-checking once ANT has a month of history.
