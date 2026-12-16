# Pre-registration 24 • more shared-close pairs: quarter floor, 60m + final 5m, and the "between" bet • 17 December 2026

Frozen before scoring any of these rules. All books are already cached:
* BTC15M (full windows);
* the final BTC5M window of each quarter-hour (from 1 Aug);
* BTC60M hour seconds 2690–3599.

Inspected beforehand: the X2 scan found that the opposite pairing to the floor priced under $1 in about two-thirds of alt-coin hours. Its payoff was not examined. The BTC5M/BTC15M feeds differed 7–13 Aug, so same-close is checked per pair and reported, never assumed.

## A. Floors (no prediction)

Costs, depth and fill are the same as X2 for each pair:
* pair cost = Σ[(ask + 0.5¢)/0.97 + 1¢];
* depth ≥ $1 on both legs;
* the valid pairing is known from the public strikes;
* the candidate is the first second the pair costs < $1;
* fill repriced at +5 s and +10 s.

Pairs:

1. **Quarter floor:** final BTC5M (strike K5) and the BTC15M window it ends (strike K15), every quarter-hour from 1 Aug. Scan 5m seconds 10–280.
2. **Hour-end floor:** BTC60M and the final BTC5M of the hour. Scan 5m seconds 10–280.

Report per pair:
* same-close count and double losses;
* events, events still under $1 at +5 s, profit at $1 per leg;
* events since 1 Oct and the last event.

Pass, for a live read-only watcher only: ≥ 10 events at +5 s since 1 Oct, zero double losses, and positive profit at +10 s.

## B. The "between" bet (prediction-dependent, so the full protocol gates apply)

The opposite pairing buys YES at the **higher** strike and NO at the **lower** strike. It pays $1 if the shared close is outside [K_low, K_high] and $0 if it lands between them.

* **Pairs:**
  * hour: BTC60M with the final BTC15M, 15m seconds 30–594;
  * quarter: final BTC5M with BTC15M, 5m seconds 10–280.
* **Rule:** at the first second where the pair cost ≤ c, fill both legs at +5 s, provided the pair cost then is ≤ c + 1¢ and depth ≥ $1. One attempt per window. Thresholds c ∈ {0.90, 0.95}, so 4 variants.
* **Accounting:**
  * $1 per leg, $23.50 start, gross daily loss cap $5 with reservations of the full pair cost;
  * weeks as protocol 9;
  * stress: +1¢ per leg, and a fill at +10 s.
* **Design screen** (before 14 Sep 08:30 UTC): ≥ 60 fills, positive mean at base and at +1¢, positive ex-best-5.
* **Later:** ≥ 60 fills, positive +1¢ and 10 s means, +1¢ weekly t > 2.4, ex-best-5 > 0, exact sign-flip p ≤ 0.05/3, and no exhaustion. At most three finalists.
* Windows whose two markets did not share a close count as they settled.

## Result (scored 17 Dec)

* **Hour-end floor (BTC60M + final BTC5M): pass.**
  * 65 events, 27 still under $1 at +5 s: +$4.90 (+$3.55 at +10 s), no losing fill.
  * 14 at +5 s since 1 Oct, last on 22 Nov.
  * 0 double losses. Same close in 3520 of 3688 hours; the exceptions are the 7–13 Aug feed week.
  * One fill (8 Aug, +$0.21) fell in that week and still paid. Without it: +$4.69.
  * 13 of the 27 fills came at the first scanned second (5m second 10), so the new 5-minute market opens out of line with the hourly one.
* **Quarter floor (final BTC5M + BTC15M): fail.** 117 events but only 9 at +5 s (+$0.59), 2 since 1 Oct. 0 double losses; same close in 14078 of 14750.
* **Between bet: fail.** All four variants lose about $1.80 a week in design (wins 51–58%, below cost), so there are no finalists.
