# Pre-registration 26 • single-leg no-arbitrage bound with the final 5-minute market • 17 December 2026

Frozen before computing these signals. It follows pre-registration 24: the hour-end floor exists because the final BTC5M market is sometimes out of line with the longer market sharing its close. Pre-registration 16 tested only the 60m-midpoint → BTC15 direction of this bound; the 5-minute pairs are untested. The outcome history has informed earlier searches, and the later half is a chronological validation set.

## Bound

Two markets share a close and have strikes K_low < K_high. Then P(YES at K_low) ≥ P(YES at K_high).

* Buy YES on the low-strike market if its cost < (high-strike market's midpoint) − m.
* Buy NO on the high-strike market if its cost < (1 − low-strike market's midpoint) − m.

Here cost = (ask + 0.5¢)/0.97 + 1¢, and midpoint = (YES mid + 1 − NO mid)/2 on a fresh, same-slot, uncrossed book. Equal strikes are skipped.

## Rules

* **Pairs:**
  * quarter: final BTC5M with BTC15M, every quarter-hour from 1 Aug;
  * hour-end: final BTC5M with BTC60M.
* **Grid:** 5m seconds 10–280. The first second where either bound trade qualifies (take the larger gap) is the one attempt for that pair-window.
* **Variants:** m ∈ {3¢, 6¢} per pair, so 4 variants.
* **Fill:**
  * at +5 s on the traded book, with depth ≥ $1 and worst price inside 15–85¢;
  * reject a rise above 3%;
  * stress: +1¢, and a fill at +10 s.
* **Account:** $1 plus a 1¢ allowance, $23.50 start, $5 gross daily cap with reservations held until close + 60 s.
* **Gates:**
  * design (before 14 Sep 08:30 UTC): ≥ 60 fills, positive base and +1¢, ex-best-5 > 0;
  * later: ≥ 60 fills, +1¢ and 10 s positive, +1¢ t > 2.4, ex-best-5 > 0, sign-flip p ≤ 0.05/3, no exhaustion;
  * at most three finalists by +1¢ t.
* Windows without a shared close (7–13 Aug feed week) count as they settled.
