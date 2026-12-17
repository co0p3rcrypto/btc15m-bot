# Strategy factory, honest version: pre-registration

**Written 2026-12-17 02:19 UTC (15:19 NZDT), before any strategy return has been computed on any split.**
At this point only the raw price and funding files are being downloaded. Nothing on validation or holdout has been looked at. `screen.py` records this file's SHA-256 in its output, so any later edit shows up.

## Question

An Instagram reel ("AlgoFactory") generated about 24,000 strategies. It kept one Nasdaq 1h strategy (profit factor 2.06 over 570 trades) after "6 validation gates, Monte Carlo and walk-forward". Commenters put its deflated Sharpe ratio at about 0.

This experiment runs the same kind of factory on crypto perps that can be traded on Hyperliquid from New Zealand. It asks: **after proper multiple-testing control, does any mechanically generated hourly strategy survive, and does it hold up on an untouched holdout?**

## Data

* **Prices:** Binance USDT-M perpetual 1h klines (data.binance.vision monthly bulk files, verified against Binance's own SHA-256 `.CHECKSUM` files), 2020-10 to 2026-11. 2020-10 to 2020-12 is used only for indicator warm-up.
* **Symbols:** BTC, ETH, SOL, XRP, LTC, DOGE, BNB, ADA. These are the 8 highest-24h-volume Hyperliquid perps (snapshot 17 Dec 2026) that have Binance perp history since 2020.
  * *Known bias:* choosing coins that are still majors today is survivorship. LUNA, FTT and other blow-ups are absent.
  * Binance prices proxy Hyperliquid prices, which track them closely.
* **Hourly grid:** complete UTC grid. A missing bar is filled as a flat bar at the previous close with zero volume (the count is reported).
* **Funding:** Binance funding history, each settlement's rate spread evenly over the hours it covers (Hyperliquid pays hourly). Longs pay positive funding and shorts receive it. Binance funding is a proxy for Hyperliquid funding, which has the same 0.01%/8h baseline.

## Execution and cost model

* **Timing:** the signal uses information up to the close of bar *t*. The position is held over bar *t+1*. A 1-bar-extra-delay check is run on the finalists.
* **Size:** one unit of notional, 1x. The position is in {-1, 0, +1}.
* **Cost:** 0.065% of notional per side (Hyperliquid taker 0.045% + 0.02% slippage), so a round trip costs 0.13% and a flip pays 2 sides.
  * Stress test: 2x costs (0.13% per side).
* **Return conventions:**
  * Sharpe, p-values, DSR and trade statistics use additive daily (UTC) net returns, annualised with sqrt(365).
  * CAGR and max drawdown, where reported, use compounded hourly equity at 1x.
* **Trade:** a maximal run of constant non-zero position. A flip ends one trade and starts another. Trade P&L includes its entry and exit costs and funding.

## Splits

| split | dates (UTC) | use |
|---|---|---|
| In-sample (IS) | 2021-01-01 to 2023-12-31 | gates G1–G4 |
| Validation (VAL) | 2024-01-01 to 2025-06-30 | gates G5, G7; G6 uses IS+VAL |
| Holdout | 2025-07-01 to 2026-11-30 | touched once, at the end, only for the groups below |

`screen.py` loads data with a hard cutoff at 2025-07-01 00:00 UTC and asserts that no holdout bar is present. Only `holdout.py` loads holdout bars.

## Strategy grammar (generated mechanically)

These apply to every family except calendar:

* **Directions:**
  * L: long-only
  * S: short-only
  * LS: long/short
* **Exits:**
  * `rule`: the family's own exit or flip rule, listed below.
  * Fixed horizon H ∈ {1, 4, 12, 24, 72} bars after the most recent qualifying signal. A new signal restarts the clock. For LS, the most recent signal's side wins.
* **Regime filter:**
  * none
  * high-vol only (24h realised vol > 720h realised vol)
  * low-vol only (24h realised vol ≤ 720h realised vol)
  * The filter flattens the position while the regime is off.

| family | parameters | entry | `rule` exit |
|---|---|---|---|
| MA cross (trend) | SMA(close) pairs (5,20) (10,50) (12,72) (20,100) (24,168) (50,200) (100,400) (168,720) | state fast>slow → long, fast<slow → short. Fixed-H uses the cross bar as the signal | state flips |
| Donchian breakout (trend) | N ∈ {24,48,96,168,336} | close > prior-N-bar high → long; close < prior-N-bar low → short | opposite N/2-bar channel break |
| Time-series momentum (trend) | N ∈ {24,72,168,336,720}, θ ∈ {0,1} | z = ln(C_t/C_t−N) / (σ_1h,720 · √N) > θ → long, < −θ → short | z crosses 0 |
| Z-score / Bollinger | N ∈ {24,72,168}, θ ∈ {1.5,2.5}, mode ∈ {revert, breakout} | z = (ln C − SMA_N ln C)/SD_N. revert: z<−θ long, z>θ short. breakout: the reverse | z crosses 0 |
| RSI (Wilder) | n ∈ {2,14,24}, bands (15,85) (30,70), mode ∈ {revert, trend} | revert: RSI<lo long, RSI>hi short. trend: the reverse | RSI crosses 50 |
| Volume shock | z of ln(quote volume) vs the previous 168 bars, m ∈ {2,3}, mode ∈ {follow, fade} | z>m → trade in (follow) or against (fade) the shock bar's return | next opposite shock |
| Taker-flow imbalance | z of taker-buy share vs the previous 168 bars, m ∈ {1.5,2.5}, mode ∈ {follow, fade} | z>m → long (follow) or short (fade); mirrored for z<−m | z crosses 0 |
| Calendar (no exits, no filters) | hour-of-day windows start ∈ 0..23 × length ∈ {1,4,8}h; day-of-week ∈ Mon..Sun; weekend (Sat+Sun) | L: long in window. S: short in window. LS: long in window, short outside | the window ends |

**Counts:**

* Per symbol, the event families give 55 parameter sets × 3 directions × 6 exits × 3 filters = 2,970 strategies.
* Calendar adds 80 × 3 = 240, for 3,210 per symbol.
* Over 8 symbols that is **25,680 configurations**.
* **N** is the number of *distinct, non-flat* position paths over IS+VAL. Configurations that produce identical paths count once, and configurations that never trade are dropped and reported. N is the trial count in the DSR and the family size in BH.

## Gates (in order; survivors must pass all seven)

| gate | rule |
|---|---|
| G1 | IS net Sharpe > 1.0 **and** IS trades ≥ 100 |
| G2 | Net P&L > 0 in ≥ 3 of the 4 equal 9-month IS blocks (2021-01→09, 2021-10→2022-06, 2022-07→2023-03, 2023-04→12). The IS is 3 years, so "half-years" becomes four equal blocks so that "3 of 4" keeps its meaning |
| G3 | IS net Sharpe at 2x costs > 0.5 |
| G4 | Monte Carlo: 1,000 reshuffles of the IS trade order. The 95th-percentile max drawdown (additive, unit notional) must be ≤ 50% of notional **and** ≤ 2 × the IS annualised net return |
| G5 | VAL net Sharpe > 0.5 with VAL trades ≥ 30, using the same parameters with no re-fit |
| G6 | Deflated Sharpe Ratio (Bailey & López de Prado 2014) ≥ 0.95 on IS+VAL daily net returns. It uses N trials, V = the cross-sectional variance of all N strategies' IS+VAL daily Sharpe ratios, and the candidate's own skew, kurtosis and T. SR0 = √V·((1−γ)Φ⁻¹(1−1/N) + γΦ⁻¹(1−1/(Ne))) |
| G7 | Benjamini–Hochberg FDR at q = 0.10 across **all N** VAL one-sided p-values (H0: mean daily net return ≤ 0; t-statistic, normal approximation) |

## Null baseline (random strategies)

Each of the N real strategies gets one **random-timing clone**:

* Within IS and within VAL separately, its trade durations are permuted among its trades and its flat gaps among its gaps. This keeps the exact trade count, exposure and holding-time distribution per split and destroys timing.
* L and S clones keep their side.
* LS clones take a random starting side per chain of back-to-back trades and then alternate, so trades never merge.
* Clones are seeded (seed 20261217) and run through G1–G7 with their own N and V.
* The result reads as: if the real funnel's counts are not clearly above the null's, the factory found nothing beyond exposure and luck.

## Holdout (touched once, after everything above is final)

Groups evaluated:

| group | contents |
|---|---|
| H1 | every G1–G7 survivor |
| H2 | a seeded random sample of 500 of the N real strategies (seed 20261217), as the comparison group |
| H3 | every real strategy that passed G1–G5, before the multiple-testing gates (a seeded sample of 500 if there are more) |
| H4 | only if H1 is empty: the 10 G1–G5 passers with the highest DSR, labelled **best non-survivors**, not survivors |

**Reported for each:** holdout net Sharpe, CAGR, max drawdown, trades, profit factor and total return, at 1x and 2x costs, beside buy-and-hold of the same perp.

## Decision rule (fixed now)

**Worth paper-trading forward on Hyperliquid** only if all four hold:

* at least one strategy passes G1–G7;
* its holdout net Sharpe ≥ 0.5 at base costs;
* its holdout net return is > 0 at 2x costs;
* it makes ≥ 20 holdout trades.

Otherwise the verdict is "nothing survives honestly". No live or paper money either way until a forward paper period of ≥ 3 months.

**Small-account math:**

* Weekly dollars = account × leverage (1x or 2x only) × holdout annualised net return / 52, for $25, $50 and $100 accounts.
* Hyperliquid's $10 minimum notional is checked.
* Position size is never raised to manufacture return.

## Sensitivity checks (reported, not gates)

* Effective number of independent trials (Li–Ji eigenvalue method on the IS+VAL daily-return correlation matrix), and the G6 count if N were replaced by N_eff.
* BH restricted to G1–G4 passers.
* A 1-bar extra execution delay and alpha vs buy-and-hold for the finalists.

## Amendments

Any change after this timestamp is logged here with the time and the reason. Gates, grammar and splits will not be changed after validation results exist. If a code bug forces a change, both the original and corrected results are reported.

* **A1 (data, 2026-12-17 02:27 UTC, before any strategy return was computed).** The bulk files lack 120 hourly bars each for SOL, XRP and LTC (2022-02-26 to 02-28 and 2022-04-01 to 04-02). These bars were filled with real bars from Binance's public futures REST klines for the same contract, not flat-filled as stated above. After the fill, 0 bars are flat-filled.
  * The screening run (02:29 UTC) recorded the original PREREG hash `97bb7e86…d52e`. This amendment changes the file hash but not any gate, split or grammar item.
* **A2 (implementation, same time).** Rolling standard deviations use an exact per-window computation, so the truncated screening build and the full holdout build agree bit-for-bit. `holdout.py` asserts this for every evaluated strategy.

