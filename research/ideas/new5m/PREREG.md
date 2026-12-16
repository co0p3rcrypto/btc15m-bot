# Pre-registration: newer 5-minute series (ANT, NVDA, ZEC). Written 16 Dec 2026 19:08 UTC, before any unseen data was fetched.

**Seen (used to pick rules):** windows opening 13 Dec 00:00 UTC through 16 Dec 12:20 UTC (closes ≤ 12:25), with 1 s World quotes (ph_*_seen.json, 1010 windows per series), plus the earlier settled results in data/stock5.
**Unseen (test set):** every finalized window that **opens at or after 16 Dec 12:25 UTC (ts 1797423900)** and has closed by the time the test fetch runs (fetch_ph.mjs with tag `test`, run right after this file). No windows are excluded, apart from those with no quotes.

## Common mechanics
- The signal is read at second s after the open: the last quote with ts−open ≤ s.
- Entry is at the chosen side's **ask at s+5** (last quote ≤ s+5), and only if ask × askQty ≥ 1. One share per trade; held to settlement.
- Cost per share: (ask + 0.005)/0.97 + 0.01. Stress: ask + 0.01.
- PnL per share = 1{side wins} − cost.

## Variants (3, Bonferroni α = 0.05/3 = 0.0167 one-sided)
- **V1 (ANT reversal, capped):** WXANT5M only. At s=10, side = opposite of the previous window's result. Enter at s=15 if ask ≤ 0.50.
- **V2 (ANT reversal, uncapped):** as V1 with no ask cap.
- **V3 (moderate favorite at s=180):** ANT, NVDA and ZEC pooled. If YES mid ∈ [0.65, 0.75), buy YES; if NO side (1 − YES mid) ∈ [0.65, 0.75), buy NO. Enter at s=185. *This is the best cell of a 48-cell in-sample scan (in-sample about +0.00 to +0.01), so it is heavily selected.*

## Pass criteria (per variant)
Pass only if all hold: n ≥ 20 trades; mean PnL under the **stress** cost > 0; one-sided t-test of stress PnL p < 0.0167.
Otherwise fail. A pass on this small sample would only justify forward paper-tracking, never trading.

## In-sample context (seen data, base cost)
V1 −0.094/share (n=260, hit 32.7%); V2 −0.083 (n=1008, hit 52.4%); V3 ANT +0.010 (171), NVDA +0.002 (151), ZEC −0.034 (151).
All 48 favorite cells and all reversal caps were negative or about zero in-sample. **Prior: expect fail.**

---
## Result (scored 16 Dec 19:2x UTC on the unseen windows, opens 12:25–19:00 UTC, 80 per series; score.py → data/new5m/score_test.json)
| variant | n | hit | mean PnL/share (base) | mean (stress) | one-sided p | verdict |
|---|---|---|---|---|---|---|
| V1 ANT reversal, ask ≤ 0.50 | 22 | 31.8% | −0.094 | −0.104 | 0.84 | FAIL |
| V2 ANT reversal, uncapped | 80 | 51.2% | −0.077 | −0.088 | 0.95 | FAIL |
| V3 favorite 0.65–0.75 at s=180, pooled | 42 | — | −0.047 | −0.057 | 0.83 | FAIL |

All three fail. The test sample is small (about 6.5 h), but every point estimate is negative and in line with the in-sample numbers.
