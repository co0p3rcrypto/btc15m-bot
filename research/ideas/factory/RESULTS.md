# Strategy factory, honest version: results

Pre-registration: `PREREG.md` (written 2026-12-17 02:19 UTC, before any return was computed; two data/implementation amendments logged there). Numbers: `results.json`. Reproduce: `bash run_all.sh`.

## Verdict

**Nothing survives.** Out of N = 24,420 distinct hourly strategies on 8 Hyperliquid-listed majors, 77 passed every in-sample and validation gate (G1–G5). **Zero** passed the deflated Sharpe ratio (G6) or Benjamini–Hochberg (G7), and that holds even when each gate is applied on its own to all N strategies. The random-timing null also ends at zero, from 11 G1–G5 passers.

* **Validation looks good, but it does not carry over.** The 77 G1–G5 passers had a median holdout Sharpe of -0.26, and only 38% made money.
* **The best-looking candidates did worst.** The ten best non-survivors (highest DSR among G1–G5) **all lost money** on the holdout (median Sharpe -0.68).
* **A random pick does about as well as the gates.** A random sample of 500 factory strategies had a median holdout Sharpe of -0.62; most of these are cost-destroyed high-turnover rules.
* **Among the passers, validation ranks the wrong way.** Within the G1–G5 passers, validation Sharpe and holdout Sharpe are rank-correlated at -0.18.

* **Bear-market context:** the holdout was a bear market, with every coin's buy-and-hold negative (Sharpe -0.04 to -0.88). The long-only passers lost less than buy-and-hold only because they held positions 10–20% of the time. That is less exposure, not an edge: they are long beta with a volatility filter, and they lost money in absolute terms.

**Not worth paper-trading on Hyperliquid.** The pre-registered decision rule needs at least one G1–G7 survivor, and there is none. A $25–$100 account would expect about **$0 per week before costs and a small loss after them**; see the small-account section.

Why AlgoFactory-style results appear anyway:

* The best of 24,420 strategies reached an IS+VAL Sharpe of 2.14, and the best random-timing clone reached 1.95.
* Given how widely the trial Sharpes are spread, the expected *maximum* Sharpe from luck alone is SR0 = 3.91.
* Profit factors of 2–4 over 100–300 trades are common among the passers (see table below), so a factory can always show you one.

## Data

* **Prices:** Binance USDT-M perp 1h klines, 2020-10 to 2026-11 (the first 3 months are warm-up only). Every monthly file was verified against Binance's SHA-256 checksum.
* **Symbols:** BTC, ETH, SOL, XRP, LTC, DOGE, BNB, ADA, the top Hyperliquid perps by volume that have history back to 2020. Choosing them is survivorship-biased, which favours long strategies.
* **Gaps:** 120 bars each for SOL, XRP and LTC were absent from the bulk dump and were filled from Binance futures REST. No bars are synthetic.
* **Funding:** Binance funding history, accrued hourly (Hyperliquid pays hourly). Longs paid about 9–19%/yr of notional in most coins during IS, and SOL shorts paid about 1%/hour at the FTX crash.
* **Costs:** 0.065% per side (0.045% taker + 0.02% slippage), so 0.13% per round trip; a 2x stress test is a gate.
* **Splits:**
  * IS: 2021-01-01 to 2023-12-31
  * VAL: 2024-01-01 to 2025-06-30
  * Holdout: 2025-07-01 to 2026-11-30 (518 days), read once

## Strategy count

* **Configs:** 25,680 configurations in 8 families:
  * MA cross, Donchian breakout, time-series momentum
  * z-score/Bollinger, RSI
  * volume shock, taker-flow imbalance
  * calendar
* **Variants:** each has L/S/LS directions, a rule exit or 1/4/12/24/72h holds, and none/high-vol/low-vol filters.
* **Dropped:** 240 never traded and 1,020 duplicated another strategy's position path.
* **N = 24,420** distinct strategies, the trial count used for deflation.
* **Effective independent trials:** 1,942 (Li–Ji eigenvalue estimate).

## Gate funnel (cumulative; real vs random-timing null)

| gate | rule | real | null | real, gate alone | null, gate alone |
|---|---|---|---|---|---|
| start | all distinct strategies | 24,420 | 24,420 | | |
| G1 | IS Sharpe > 1 and ≥ 100 IS trades | 826 | 441 | 826 | 441 |
| G2 | ≥ 3 of 4 IS 9-month blocks positive | 649 | 341 | 4110 | 3540 |
| G3 | IS Sharpe at 2x costs > 0.5 | 636 | 339 | 2572 | 1746 |
| G4 | MC reshuffle p95 max DD ≤ 50% and ≤ 2× IS annual return | 128 | 53 | – | – |
| G5 | VAL Sharpe > 0.5, ≥ 30 VAL trades (no re-fit) | 77 | 11 | 3422 | 2711 |
| G6 | Deflated Sharpe ≥ 0.95 (IS+VAL, N trials) | 0 | 0 | 0 | 0 |
| G7 | BH FDR q = 0.10 on VAL p-values, all N | 0 | 0 | 0 | 0 |

**How to read the funnel:**

* **G1–G5:** the real factory passes about 7× more strategies than the null, so there is *some* structure in-sample.
  * Almost all of it is long-only momentum with a high-vol filter on SOL and ADA, the coins with the biggest 2021 run.
  * It did not survive the holdout.
* **G6, DSR:**
  * V[SR] (daily) = 2.52e-03, so SR0 = 3.91 annualised.
  * Best observed IS+VAL Sharpe = 2.14; max DSR = 0.0000.
* **G7, BH:**
  * The smallest VAL p-value is 0.00023.
  * The first BH rejection would need p ≤ 4.1e-06, so no rejections.

### Funnel by family (real)

| family | n | G1 | G2 | G3 | G4 | G5 | G6 | G7 |
|---|---|---|---|---|---|---|---|---|
| calendar | 1,920 | 11 | 8 | 3 | 0 | 0 | 0 | 0 |
| donchian | 2,160 | 83 | 59 | 59 | 10 | 9 | 0 | 0 |
| ma | 3,456 | 87 | 70 | 70 | 14 | 7 | 0 | 0 |
| rsi | 4,502 | 107 | 94 | 88 | 20 | 9 | 0 | 0 |
| taker | 1,728 | 20 | 19 | 19 | 2 | 1 | 0 | 0 |
| tsmom | 3,742 | 285 | 221 | 219 | 44 | 27 | 0 | 0 |
| volshock | 1,728 | 44 | 31 | 31 | 2 | 1 | 0 | 0 |
| zscore | 5,184 | 189 | 147 | 147 | 36 | 23 | 0 | 0 |

## Survivors

**None.** H1 is empty, so the pre-registered fallback group H4 was evaluated instead: the 10 G1–G5 passers with the highest DSR. These are **not survivors**. Each had DSR ≈ 0, and they are shown only to show what the best-looking factory output does out of sample.

| rule | IS Sharpe / CAGR / maxDD / trades / PF | VAL Sharpe / CAGR / maxDD / trades / PF | **Holdout** Sharpe / CAGR / maxDD / trades / PF | holdout 2x-cost ret |
|---|---|---|---|---|
| SOL 1h: 720-bar time-series momentum, abs(z)>0; long-only; hold 24h after the latest signal, only while 24h vol > 30d vol | +2.54 / +397.3% / 53% / 227 / 3.24 | +1.03 / +34.4% / 49% / 133 / 1.38 | **-0.51 / -17.7% / 42% / 123 / 0.87** | -35.4% |
| SOL 1h: 720-bar time-series momentum, abs(z)>1; long-only; hold 72h after the latest signal, only while 24h vol > 30d vol | +2.28 / +241.3% / 49% / 146 / 3.95 | +1.07 / +29.7% / 28% / 74 / 1.70 | **-0.78 / -15.3% / 30% / 40 / 0.60** | -25.0% |
| SOL 1h: SMA50/SMA200 cross (trend); long-only; exit when the cross reverses, only while 24h vol > 30d vol | +2.35 / +283.2% / 46% / 218 / 3.18 | +0.56 / +12.3% / 36% / 106 / 1.21 | **-0.03 / -4.0% / 33% / 100 / 1.05** | -17.2% |
| BNB 1h: z-score of log close vs 24-bar mean, abs(z)>1.5, revert; long-only; hold 24h after the latest signal, only while 24h vol > 30d vol | +1.68 / +106.1% / 50% / 314 / 2.16 | +1.39 / +39.9% / 29% / 130 / 1.70 | **-1.29 / -36.3% / 58% / 149 / 0.61** | -56.6% |
| XRP 1h: z-score of log close vs 72-bar mean, abs(z)>2.5, revert; long-only; hold 1h after the latest signal | +1.68 / +35.8% / 24% / 304 / 1.80 | +0.54 / +7.1% / 23% / 158 / 1.20 | **-0.83 / -19.5% / 35% / 137 / 0.66** | -38.5% |
| SOL 1h: 720-bar time-series momentum, abs(z)>1; long-only; hold 24h after the latest signal, only while 24h vol > 30d vol | +2.34 / +220.5% / 54% / 136 / 3.77 | +1.03 / +25.4% / 22% / 62 / 1.82 | **-0.40 / -8.2% / 20% / 35 / 0.74** | -15.4% |
| ADA 1h: SMA168/SMA720 cross (trend); long-only; exit when the cross reverses, only while 24h vol > 30d vol | +1.81 / +119.4% / 44% / 181 / 2.53 | +1.59 / +77.0% / 30% / 86 / 1.96 | **-0.77 / -21.5% / 54% / 80 / 0.71** | -36.1% |
| ADA 1h: 720-bar time-series momentum, abs(z)>1; long-only; hold 12h after the latest signal, only while 24h vol > 30d vol | +1.98 / +101.7% / 31% / 102 / 3.80 | +1.94 / +90.5% / 21% / 39 / 3.61 | **-0.58 / -9.9% / 27% / 19 / 0.59** | -15.8% |
| ADA 1h: 720-bar time-series momentum, abs(z)>1; long-only; hold 24h after the latest signal, only while 24h vol > 30d vol | +1.80 / +85.6% / 50% / 105 / 3.11 | +2.14 / +102.0% / 21% / 36 / 4.60 | **-0.86 / -13.2% / 29% / 19 / 0.44** | -20.2% |
| SOL 1h: 720-bar time-series momentum, abs(z)>1; long-only; hold 12h after the latest signal, only while 24h vol > 30d vol | +2.29 / +215.3% / 35% / 129 / 3.75 | +0.68 / +13.5% / 26% / 61 / 1.47 | **-0.28 / -6.3% / 20% / 31 / 0.80** | -12.4% |

Holdout buy-and-hold at 1x including funding, for context:

| symbol | Sharpe | CAGR | max DD |
|---|---|---|---|
| BTC | -0.88 | -36.6% | 57% |
| ETH | -0.21 | -27.0% | 70% |
| SOL | -0.46 | -41.4% | 75% |
| XRP | -0.63 | -46.6% | 77% |
| LTC | -0.47 | -40.2% | 73% |
| DOGE | -0.66 | -53.3% | 83% |
| BNB | -0.04 | -13.2% | 64% |
| ADA | -0.88 | -62.7% | 87% |

## Holdout comparison groups (evaluated once)

| group | n | median Sharpe | share with return > 0 | share with Sharpe > 0.5 | median ann. return (1x costs) | median ann. return (2x costs) | Spearman(VAL Sharpe, holdout Sharpe) |
|---|---|---|---|---|---|---|---|
| H2 random 500 of N | 500 | -0.62 | 24% | 10% | -11.9% | -23.5% | +0.34 |
| H3 all G1–G5 passers | 77 | -0.26 | 38% | 12% | -5.2% | -11.0% | -0.18 |
| H4 best 10 non-survivors | 10 | -0.68 | 0% | 0% | -13.0% | -15.7% | -0.48 |

## Sensitivity checks

* **Effective-N (pre-registered):** with N_eff = 1,942 in place of N, SR0 = 3.30. G1–G5 ∧ DSR(N_eff) ≥ 0.95 passes **0**.
* **BH within G1–G4 passers only (pre-registered):** 0 rejections.
* **Post-hoc, most lenient DSR (not pre-registered):**
  * Setup: V = 1/T (pure estimation noise, which ignores the extra spread from cost-destroyed strategies) and N_eff trials.
  * Real: SR0 = 1.62, max DSR = 0.897, and G1–G5 passers with DSR ≥ 0.95 = **0**.
  * Null: 0.
  * Break-even: under these lenient assumptions, the single best IS+VAL Sharpe would reach DSR 0.95 only if no more than about **301 strategies** had been tried.
* **Execution:** the H4 table also has a 1-bar-delay holdout Sharpe and holdout alpha vs buy-and-hold in `results.json`.

## Small-account economics ($25–$100, 1–2x)

There is no survivor, so the honest expectation is about **$0/week before costs and slightly negative after**. For illustration only, the top non-survivor (SOL 1h: 720-bar time-series momentum, |z|>0; long-only; hold 24h after the latest signal, only while 24h vol > 30d vol) returned -15.1%/yr on the holdout:

| account | 1x | 2x |
|---|---|---|
| $25 | $-0.07/wk | $-0.14/wk |
| $50 | $-0.14/wk | $-0.29/wk |
| $100 | $-0.29/wk | $-0.58/wk |

Even a genuine Sharpe-1 edge with about 30%/yr return would make about $0.15–$1.15 per week on $25–$100 at 1–2x. That is a small amount, but Hyperliquid's $10 minimum notional is not a constraint at these sizes.

## Caveats

* **Venue:** Binance prices and funding stand in for Hyperliquid's. Neither has intrabar stops, partial fills or liquidation modelling at 1x.
* **Symbol choice:** today's majors were chosen with hindsight, which flatters long strategies. A clean result would only get worse without that bias.
* **Scope:** the grammar is broad but finite. A different grammar is a new set of trials and needs its own N.

