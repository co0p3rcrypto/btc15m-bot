# Bar strategy screening

This is a research filter for hourly perpetual-futures signals. The World binary strategies use a separate, quote-by-quote ledger. An hourly result measures net change per unit of entry notional. It does not demonstrate that a venue permits a $1 order or that Spotter can trade that strategy.

## Usage

From research/gates run `python3 -IB run_idea.py --strategy strategies/rsi2_pullback.py --npz BTCUSDT`. The factory price data and monthly raw funding archives must be present. Alternatively supply `--csv file.csv` with timestamp, open, high, low, close and optional funding at the bar open. Supply the actual cost per side with `--cost` when known. The default assumption of 0.065% per side is a sensitivity scenario.

Use a strategy with `PARAMS` and `signals(df, p)` returning one of −1, 0, 1 for each completed bar. The next bar's opening price is an execution approximation. The engine holds the quantity purchased with one unit of notional at entry until a change in position. It charges funding at the start of the reporting hour on the carried position before processing orders, with the open as a proxy for the mark. Both sides of a reversal pay fees. Every evaluation slice starts flat, may use the prior completed signal and closes any remaining position at the final close. The report shows the independently evaluated training and testing slices. The full-sample metric also includes a continuous simulation.

The runner compares the entire signal series against signals recomputed on truncated data at training boundaries and selected position changes. An inconsistency returns INVALID with exit code 2. Passing a sample of truncations cannot rule out every use of future information. The input tables and strategy code still need review.

## Interpretation

The gate definitions and thresholds are in gates.py. Run `python3 -B -m unittest discover -s research/gates` from the repository root. The deliberate next-bar leak must be INVALID and the random control must be REJECT on the ETH history. Only use a CANDIDATE for further investigation. The deflated Sharpe correction is limited to the grid inside that run, not previous searches, other strategies or other assets. Repeated inspection of the same holdout makes it a historical comparison.

## Audit on 17 December 2026 UTC

The earlier hourly factory files allocated each realized funding rate over prior bars. Using those arrays for decisions disclosed future information. The validator now uses the timestamped [Binance funding history](https://www.binance.com/en-AE/support/faq/detail/360033525031) for cash flows and for the signal column. A comparison of the monthly and local API archives across eight symbols matched all 54,123 event hours and rates within 1e-10. This change applies to this validator only. Earlier factory studies that used accrued costs retain their original methodology.

Other corrections include charging both fees on flips without double counting, excluding earlier profits from held-out trades, including terminal costs and initial losses, giving every day a chance to appear in resampled blocks, using unrounded threshold checks and fixing a one-bar extension of the funding-fade holding period.

All nine combinations of RSI pullback, funding fade and Donchian breakout on BTC, ETH and SOL remain rejected. In an intermediate check, BTC funding fade moved from a held-out profit factor of 1.77 to 0.97 after fixing cash flows and accounting. Correcting the extra bar of holding changed the winning training configuration again. The final test had seven trades with no gains. ETH Donchian had a 1.30 profit factor and 0.70 annualized Sharpe on the test slice, but walk-forward efficiency was negative. Do not use these simulated returns to raise stakes.

## 18 December 2026 UTC screens (cost 0.045%/side, HL taker)

Two new ideas, all REJECT on BTC, ETH and SOL. Held-out results:
- volshock_fade (fade a >z·σ hour on >m× median volume, hold h): PF 0.89 / 0.69 / 0.92 (184 / 353 / 321 trades).
- hour_season (trade next clock hour if its trailing-day mean return has |t| above a cut): PF 0.59 / 0.25 / 0.00 (19 / 54 / 7 trades).
- btc_leadlag (alt under-reacted to a >z·σ BTC hour, follow BTC for 1–2 h): REJECT on all seven alts. Held-out PF 0.65–0.87 on six; LTC 1.07 (154 trades) passes only the out-of-sample gate and fails the rest, consistent with 1-in-7 noise.
