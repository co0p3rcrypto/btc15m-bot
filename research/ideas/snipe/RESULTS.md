# Hyperliquid funding snipe — results (2026-12-17)

Verdict: **the mechanics work, but the trade does not.** Funding is a snapshot. A position opened about a minute before the hour
receives the full hour's funding. But the only coins with funding big enough to clear fees have spreads of 30–60 bp and
$100–$2,000 at the touch. Real taker P&L is negative for every pre-registered rule. No executor is proposed.

## 1. Mechanics (official docs, saved in data/snipe/docs/)
- https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding :
  "The funding rate on Hyperliquid is paid every hour. The funding rate is added or subtracted from the balance of contract
  holders at the funding interval." · "Note that the funding payment at the end of the interval is
  `position_size * oracle_price * funding_rate`." · "The premium is sampled every 5 seconds and averaged over the hour." ·
  `F = Average Premium Index (P) + clamp(interest rate - P, -0.0005, 0.0005)` on an 8h basis, "paid every hour at one eighth"; interest
  "0.01% every 8 hours, which is 0.00125% every hour". **Cap: "Funding on Hyperliquid is capped at 0.5%/hour"** (not 4%/h).
  HIP-3: `premium = 0.5*(impact_bid_px + impact_ask_px)/oracle_px - 1`, with a deployer funding multiplier and interest rate.
- The docs say holders "at the funding interval" are paid. They never mention time-weighting. **Empirical check** (`mech_check.py`, public
  userFills/userFunding of takers seen trading in the last 2 minutes before T): 31 payments were exactly szi × oracle × rate (ratio
  0.9996–1.0029). 4 positions opened from flat 65–115 s before T were paid the **full hour** (ratio 1.0000; time-weighting would have paid 2–3%).
  4 positions opened and closed again before T were paid nothing. → **Snapshot at the hour.**
- Fees (https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees): base tier perps taker 0.045%, maker 0.015%.
  HIP-3 fee = base × (s+1 if s<1 else 2s) × (0.1 if growth mode), where s = deployerFeeScale. Most xyz/para/io
  markets have s = 1 with growth mode, giving taker 0.009% and maker 0.003%. Without growth mode it is 0.09% / 0.03%.
- predictedFundings covers the first (main) dex only. At T−30 s the predictor error vs. the realised rate was 0.011 bp (n = 295). Sign agreement for |pred| ≥ 3 bp was 100%.

## 2. Historical drift (hist_drift.py → hist_result.json, hist_drift_out.txt)
372 coins (179 main, 193 HIP-3), 84 funding hours to 02:00 UTC 17 Dec, 29,714 coin-hours. Prices are 1-minute candle **trade** prices, so spreads are not included.
The realised rate is used as the signal. "adv" = adverse move from minute 58 close to minute 00 close, in bp (+ = against the receiver).

| venue | bucket | n | mean abs funding (bp) | adv 58→00 | post 59→01 | net of 2×taker |
|---|---|---|---|---|---|---|
| main | <1 | 13,573 | 0.16 | −0.42±0.32 | +0.39 | −8.4 |
| main | 1–3 | 503 | 1.67 | +1.11±1.22 | +0.43 | −8.4 |
| main | 3–10 | 128 | 4.95 | +0.95±4.48 | +2.21 | −5.0 |
| main | ≥10 | 47 (5 coins) | 25.1 | **+44.6±19.1** | +47.6 | **−28.5** |
| HIP-3 growth | 3–10 | 455 | 4.80 | −1.96±1.18 | +0.68 | +5.0 (no spread) |
| HIP-3 growth | ≥10 | 85 | 21.5 | +2.66±3.32 | +6.05 | +17.0 (no spread) |
| HIP-3 normal | ≥10 | 43 | 17.8 | −12.0±10.2 | +9.16 | +13.7 (no spread) |

On main perps with extreme funding, the minute after T moves hard against the receiver: +40 bp on average in minute 00, which is the footprint of snipers exiting.
HIP-3 shows no such drift, but most HIP-3 high-funding coin-hours are on books that barely trade (median prior-hour volume is often $0–$2k), so "no drift" partly means "stale price".

## 3. Pre-registration
`PREREG.md` and `rules.json` were frozen at 07:01 UTC (SHA-256 in `prereg.sha256`) before any scored cycle.
- R1: main, |predictedFundings| ≥ 9 bp/h, mid in/out, −9 bp.
- R2: HIP-3, |ctx funding| ≥ 2×taker(coin) + spread + 2 bp, ≥ $1k at the touch, book P&L for $1k.

## 4. Forward test (score_forward.py → forward_result.json, score_out.txt)
7 hourly cycles, T = 08:00–14:00 UTC 17 Dec. All 7 are complete: 22/22 ticks, 8 book snapshots, websocket up, 0 × 429.
**Gaps:** the first recorder run (from 02:20 UTC) died with the agent session at ~02:40 UTC, so cycles 03:00–07:00 were never recorded. The recorder was restarted at 07:01 under `caffeinate` in a detached session and finished on schedule at 14:05. There are no gaps inside 08:00–14:00.
Cycles were planned to stop at 14:00, so later hours were not recorded.

| rule | n | mean P&L (bp) | t (hour-clustered) | hit | real taker, book $1k | book $10k |
|---|---|---|---|---|---|---|
| **R1 main taker (mid)** | 8 (NOT×6, PNUT×2) | +54.3 | 1.01 | 50% | **−40.2** | −165 (n 7) |
| **R2 HIP-3 cost-aware** | **0** | — | — | — | — | — |
| S1 main maker (mid, upper bound) | 19 | +32.2 | 1.22 | 58% | −24.7 | −84 |
| S2 HIP-3 fee-hurdle (mid) | 83 | +9.2 | 2.48 | 74% | **−139** | −216 |
| S3 HIP-3 maker (mid, upper bound) | 233 | +2.7 | 2.01 | 64% | −111 | −161 |

- R1 is **inconclusive** under the pre-registered criteria (n < 15). Funding earned averaged +21.7 bp. The mid result swings on 1-tick moves: NOT's tick is about 30 bp. The book result is negative, because the median spread is 30 bp and the median touch on the receiving side is $600.
- R2 **never fired.** In 7 hours, no HIP-3 coin had funding greater than its quoted spread + fees + 2 bp.
- The positive mid-based HIP-3 numbers (S2/S3) cannot be captured. The median spread is 50 bp and the median touch is $82, against median funding of 2.9 bp.
- Bbo mid path around T (51 coin-hours with |pred| ≥ 3 bp) was slightly favourable to the receiver and noisy. There was no clear sniper footprint in taker flow.

## 5. Capacity
Coins that cleared the fee hurdle have $100–$5k at the touch, 0 depth within 10 bp, and spreads of 28–98 bp. A $1k clip already loses money.
In the whole day, only the 17 Dec 02:00 snapshot showed liquid high-funding books (xyz:SOXL/SOXS: 8–10 bp/h predicted, 2–3 bp spread, touch $1k–$100k).
That case was outside the forward window and is untested.

## 6. Verdict
Not tradeable as specified. The snapshot rule is real. But extreme funding on HL appears only on illiquid books, where the round-trip spread
(30–60 bp) is several times the hourly funding (3–20 bp). The one liquid case seen (SOXL/SOXS overnight, growth-mode fees 1.8 bp
round trip) would be the only thing worth a narrow follow-up: rule R2 recorded across US overnight hours (00:00–08:00 UTC).
No executor design is given because no rule passed.

## Files
ideas/snipe: hl.mjs, fetch_hist.mjs, recorder.mjs, hist_drift.py, score_forward.py, forward_diag.py, mech_check.py,
PREREG.md, rules.json, prereg.sha256, hist_result.json, hist_drift_out.txt, forward_result.json, forward_diag.json,
mech_result.json, score_out.txt, RESULTS.md.
data/snipe: docs/ (raw doc markdown), hist/ (funding, candles, universe), live/ (cycle_*, bbo_*, trades_*, bg.jsonl, recorder.log).
