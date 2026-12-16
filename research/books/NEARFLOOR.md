# Pre-registration 27 — near-floor pairs with a "between" bonus (17 Dec 2026, before any near-floor cost is read)

Two World markets that share a close but have strikes K_low < K_high form the **floor pairing**: YES at K_low plus NO at K_high. It pays $1 always, and $2 if the close lands strictly between the strikes. Below a $1 cost it is the floor (pre-regs 24, X2, X3). This test asks whether pairs costing **just above** $1 are worth buying: profit = 1[between] − (cost − 1), so the loss is capped at a few cents and the bonus is about $1. Pre-reg 24's "between" bet was the opposite pairing and lost. This is a separate, prediction-dependent family, so the full Protocol 9 gates apply.

* **Data:** cached BTC books and labels only (world-box.json, research/data/history). The same pairs as pre-reg 24:
  * hour15: WXBTC60M + final WXBTC15M, 15m seconds 30–594;
  * hour5: WXBTC60M + final WXBTC5M, 5m seconds 10–280;
  * quarter: WXBTC15M + final WXBTC5M, 5m seconds 10–280.
  Equal strikes are skipped.
* **Signal:** the first second in the window where the floor-pairing leg-cost sum c is in [1.00, C], with C ∈ {1.02, 1.04}. Leg cost = (ask + 0.005)/0.97 + 0.01. Both legs need ≥ $1 displayed. That makes 3 pairs × 2 caps = 6 variants.
* **Fill:** +5 s cost, refused if above c + 1¢. Stress: +1¢ per leg, refused if above c + 3¢. Slow: +10 s. Pay = 1 + 1[between], from the real World results of both markets.
* **Account (pre-reg 24 replay, unchanged):** one pair per signal, $23.50 start, $5 gross daily cap with reservations held until settlement.
* **Gates:** Protocol 9 design screen (≥ 60 fills, base and stress mean > 0, ex5 > 0). Then up to 3 finalists, ranked by design stress t. Later (from 14 Sep) pass: ≥ 60 fills, stress and slow mean > 0, stress t > 2.4, ex5 > 0, sign-flip p ≤ .05/3, never exhausted.

## Result (17 Dec 2026) — FAIL (no finalist)
| variant | signals | design fills | wins | $/wk base | +1¢ | +10 s |
|---|---|---|---|---|---|---|
| hour15 ≤ 1.02 | 63 | 7 | 1 | +0.07 | +0.06 | −0.00 |
| hour15 ≤ 1.04 | 98 | 6 | 0 | −0.01 | −0.02 | −0.01 |
| hour5 ≤ 1.02 | 66 | 5 | 0 | −0.00 | −0.01 | +0.02 |
| hour5 ≤ 1.04 | 94 | 8 | 2 | +0.07 | +0.05 | +0.01 |
| quarter ≤ 1.02 | 134 | 4 | 3 | +0.08 | +0.07 | +0.08 |
| quarter ≤ 1.04 | 305 | 8 | 1 | +0.07 | +0.05 | +0.07 |

Near-floor prices last about as briefly as floors: the +5 s cost moves more than 1¢ in most signals, so no variant reaches 60 design fills. The between bonus can't be measured at a tradable size.
