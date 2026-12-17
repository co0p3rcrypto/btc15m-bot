# One-command idea validator (our own nine-gate harness)

This is a standard validation method, written from scratch. It does what paid "alpha search" kits do, on our own data and venues.

## How to use it

1. Describe the idea in plain English: market, timeframe, entry, exit, filters, and which numbers may vary.
2. Claude writes `strategies/<name>.py`, which contains `PARAMS` (the grid of values to search) and `signals(df, p)` (a position of −1, 0 or 1 per bar, acted on from the next bar).
3. Run it:
   - `python3 -I run_idea.py --strategy strategies/<name>.py --npz BTCUSDT` uses the factory's Binance perp hourly data, 2020-10 to 2026-11, with funding.
   - Or use `--csv file.csv`, with columns timestamp, open, high, low, close, and optionally funding.
   - The default cost is 0.065% per side (Hyperliquid taker fee plus slippage). Change it with `--cost`.

The output is a verdict, plus `reports/<name>_<data>/DASHBOARD.html` and `result.json`.

## The verdict

The gates are fixed in `gates.py`. A strategy is CANDIDATE if every gate passes, REVIEW if nothing fails but something warns, and REJECT if any gate fails.

| Gate | Rule |
|---|---|
| Sample size | ≥ 100 trades (≥ 200 for a clean pass) |
| Out-of-sample | Sharpe > 0 and profit factor > 1 on the final 30%, which plays no part in the search |
| Cost stress | Out-of-sample profit factor > 1 at 2× costs |
| Walk-forward | Re-search on a rolling train window and score once on the next window; ≥ 60% of windows positive and efficiency ≥ 0.5 |
| Bootstrap | Daily out-of-sample returns resampled in 10-day blocks; Sharpe > 0 in ≥ 90% of resamples |
| Monte Carlo drawdown | 95th-percentile drawdown of reshuffled trades ≤ 30% at 100% notional |
| Parameter plateau | ≥ 50% of one-step neighbours still have out-of-sample Sharpe > 0 |
| Profit source | ≥ 60% of profit from price rather than funding |
| Deflated Sharpe | ≥ 0.95 after accounting for every configuration searched |

## Selftests

These two must always behave as stated:
- `strategies/_selftest_peek.py` cheats by reading the next bar and must come out CANDIDATE.
- `strategies/_selftest_random.py` trades at random and must come out REJECT.

## First runs (2026-12-18)

RSI-2 pullback, funding-extreme fade and Donchian breakout were each run on BTC, ETH and SOL. **All 9 runs were REJECT.** For example, Donchian on ETH had an out-of-sample Sharpe of 0.59 but failed walk-forward, bootstrap and the plateau.

CANDIDATE is not proof. A candidate still needs a forward paper test.
