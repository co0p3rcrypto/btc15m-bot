# Edge search pre-registration — 15 Dec 2026

Written and committed before any per-second result was computed. Nothing below may change after results are seen; additions must be labelled as post-hoc.

## Data
- World WXBTC15M YES percentage, 1-second resolution, seconds 0–600 of every window (public `percentage-history`).
- Binance BTCUSDT 1-second klines (close, taker flow), public data.binance.vision.
- Coinbase BTC-USD 1-minute candles for the rebuilt Grade A model.
- Design period: 15 Jun – 14 Sep 2026. Test period: 14 Sep – 14 Dec 2026 (13 weeks each, 8,736 windows each).

## Account and costs (all families)
$23.50 start, $1 stake + 1¢ fee via (World price + 1¢ + extra)/0.97, entry band 15–70¢, at least 5 minutes left (entry second ≤ 600), one entry per window, $1.25 daily limit (one loss), settlement at closedAt + 60 s.
Execution latency L: signals observed at second s are filled at the World price at s + L. Selection uses L = 5 s; L = 2 s is reported for information.

## Hypothesis families
1. **Lead-lag (BTC leads World).** BTC 1 s move over the last k ∈ {5, 10, 20, 30} s ≥ x ∈ {3, 5, 8} bp, World has not moved in that direction over the same k seconds (Δ ≤ 0). Buy BTC's direction. 12 variants.
2. **Delta gap.** Predicted World change = φ(Φ⁻¹(p))·Δln S / (σ√τ), σ = stdev of the previous 30 one-minute Binance log returns, τ = minutes left. Signal when predicted − actual World change over k ∈ {5, 10, 30} s ≥ g ∈ {2, 4, 6} points. Buy the side World under-reacted to. 9 variants.
3. **World overshoot.** World moves ≥ y ∈ {5, 8, 12} points in k ∈ {10, 30} s while BTC moved < 1 bp in that direction. Fade World. 6 variants.
4. **Taker flow.** Binance taker flow over k ∈ {10, 30} s in the top 1% / 5% of absolute values (thresholds from the design period), World not moved in that direction. Buy the flow direction. 4 variants.
5. **Grade A timing.** 6.1 MR ≥15¢ on rebuilt Grade A calls at minutes {1–3}, {4–6}, {7–10}, {1–10}. 4 variants.
6. **Grade A session.** Same control restricted to UTC 00–08, 08–13, 13–21, 21–24, weekdays, weekends. 6 variants.
7. **Grade A volatility.** Same control in the low or high half of 30-minute realised volatility (median from the design period). 2 variants.

Total: 43 variants.

## Selection and pass rule
1. Score every variant on the design period at +1¢ (L = 5 s for families 1–4).
2. Take the 3 variants with the highest weekly t-statistic that are also positive at +1¢. If none, stop: no edge.
3. Score those 3 once on the test period. A variant passes only if, on the test period: weekly t > 2.4 (Bonferroni for 3, one-sided 5%), positive at +1¢, positive without its top 5 wins.
4. A passing variant goes to live paper trading only. No stake increase before live confirmation.

Diagnostic (no trading decision): cross-correlation of future World changes with past BTC changes at 1–60 s lags.
