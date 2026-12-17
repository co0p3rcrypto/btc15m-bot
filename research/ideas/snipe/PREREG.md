# PREREG — Hyperliquid hourly funding snipe (forward test)

Frozen 2026-12-17 07:01 UTC, before any scored cycle was recorded. Machine-readable copy: `rules.json`
(read by `score_forward.py`). SHA-256 of both files is in `prereg.sha256`.

History of this file: a first recorder run (started 02:20 UTC) died with the agent session at ~02:40 UTC before
recording any cycle, so no forward data existed when this was written. Historical design data: `hist_drift.py`
on candles for the 51 coins with the most extreme funding (ordered first), 84 hours to 02:00 UTC 2026-12-17.

## Mechanics assumed (docs; empirical check in `mech_check.py`)
Funding is paid hourly to holders at the funding time: payment = position_size × oracle_price × rate
(docs, trading/funding). Rate = hour average of 5-s premium samples, interest 0.00125%/h, clamp ±0.05% (8h basis), cap 0.5%/h.

## Data
- `recorder.mjs` (restarted 07:01 UTC), cycles T = 08:00 … 14:00 UTC (7 cycles) are scored. No P&L is computed
  before the 14:00 cycle is complete; only health checks (counts) and the mechanics check.
- If the session ends early, all complete cycles before that point are scored and the stop reason stated.

## Definitions (all rules)
- Predictor at T−30 s: main dex → `predictedFundings` HlPerp rate from the tick requested at T−30 s;
  HIP-3 → `metaAndAssetCtxs.funding` from the T−30 s tick (predictedFundings does not cover HIP-3).
- Side = receiving side: short if predictor > 0, long if < 0. Enter T−30 s, exit T+30 s.
- Mid = `allMids` at the T−30 s / T+30 s ticks. Realised rate = `fundingHistory` row at T.
- funding_bp = −side × realised × oracle(T)/mid(T−30) × 1e4; price_bp = side × (mid(T+30)/mid(T−30) − 1) × 1e4.
- Fee per side: main taker 4.5 bp, maker 1.5 bp; HIP-3 = base × (s+1 if s<1 else 2s) × (0.1 if growthMode),
  s = deployerFeeScale from meta (docs fee formula). Typical xyz growth-mode: taker 0.9 bp, maker 0.3 bp.
- Book: REST `l2Book` at ~T−30/T+30 s (15 most extreme candidates), else websocket l2Book (≤ ~9 s old), else bbo.
  Book P&L(q) = funding_bp + side × (VWAP_exit(q)/VWAP_entry(q) − 1) × 1e4 − 2 × taker fee.

## Primary rules
- **R1 (task rule, main perps, taker):** |predictor| ≥ 2 × taker = 9.0 bp/h. P&L = funding_bp + price_bp − 9.0 bp (mid).
- **R2 (cost-aware, HIP-3, taker):** |predictor| ≥ 2 × taker(coin) + quoted spread at T−30 s + 2.0 bp, and ≥ $1,000 at the
  touch on the entry side. Primary metric: book P&L at $1,000.

## Secondary (reported, not decisive)
S1 main maker (|pred| ≥ 3 bp, mid − 3 bp; upper bound, ignores fill risk); S2 HIP-3 fee-hurdle taker at mid
(|pred| ≥ 2 × taker(coin)); S3 HIP-3 maker at mid; S4 the R2 logic on main perps. $10k book P&L for all.

## Decision
A primary rule "works" if n ≥ 15 trades, mean primary P&L > 0, hour-clustered t ≥ 2.24 (Bonferroni for 2 rules,
one-sided 2.5%), hit rate > 50%. "Fails" if mean ≤ 0. Otherwise "inconclusive". Capacity = touch size and depth
within 10/25 bp on the entry side.

Historical note used for design (post-hoc, candles = trade prices, no spreads): main |f| ≥ 10 bp had adverse drift
58→00 of +44.6 ± 19.1 bp (n = 47, 5 coins), mostly in the first minute after T; HIP-3 growth-mode 3–10 bp had
−2.6 ± 1.2 bp (favourable), n = 417. Hence R2 adds the spread and a 2 bp margin; R1 kept as the task asked.

## Replication window (added 2026-12-17 ~21:40 UTC, before recording)

R2 is unchanged. The recorder runs again over every hour from 22:00 to 09:00 UTC (18 Dec), which covers US overnight and the Asia session, where xyz:SOXL/SOXS showed 8–10 bp/h. The rules, scorer and pass criteria are exactly as frozen above (hashes in `prereg.sha256`), and only the new hours are scored. R1 is scored descriptively.
