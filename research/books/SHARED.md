# Pre-registration 18 • shared-close relative value • 16 December 2026

Frozen before computing any signal or payoff. Inspected beforehand, without outcomes: the median displayed ask premiums (BTC60M ≈ 3¢ and BTC15M ≈ 1.8¢ in the final quarter-hour) and the timing of the strike. World's strike matches the 60 s Binance mean *before* the open (signed basis about −8.7 bp, varying about 2 bp over two hours). The outcome history has already informed earlier searches. Its second half is a chronological validation set, never an independent experiment, and a pass can only qualify a rule for prospective paper observation.

## Idea

Two World markets that settle on the **same** closing TWAP but have different strikes are one distribution priced twice. The hour pair is BTC60M and the final BTC15M of the hour: 3816 of 3816 closes match, and the 60m strike equals the first 15m strike. The quarter pair is BTC15M and its final BTC5M. With spot known, one market's midpoint implies the remaining spread of the close (σ√τ), and that implies a fair price for the other market. Trade the second market only if its executable price is below that fair value by a margin. This is not arbitrage and does not assume an atomic two-leg order. Only one leg is bought.

## Rules

* **Spot:** the Binance 1 s close for the last completed second (the second before the decision), multiplied by e^b. Basis b = ln(K) − ln(mean Binance over the 60 s before that market's open), using the newest market in the pair whose strike was known at its open: the final BTC15M (hour pair) or the final BTC5M (quarter pair).
* **Oracle:** midpoint m = (YES mid + 1 − NO mid)/2 on the oracle market's book at the same second (fresh, same slot, not crossed). Require 0.12 ≤ m ≤ 0.88 and |ln(S/K_oracle)| ≥ 2 bp. Implied width w = ln(S/K_oracle)/Φ⁻¹(m) must be positive; otherwise there is no signal.
* **Fair value:** fair YES of the traded market = Φ(ln(S/K_traded)/w). The fair value of NO is 1 − fair YES.
* **Signal:** edge = fair(side) − worst price, with worst = (displayed ask + 0.5¢)/0.97 + 1¢ allowance. Take the side with the larger edge if edge ≥ M. Use the first qualifying grid point per traded market (one attempt). Refusals consume the market.
* **Grid:**
  * Hour pair: BTC15M clock seconds 60 to 590, every 5 s (hour seconds 2760 to 3290). At least 310 s remain in both markets.
  * Quarter pair: BTC5M clock seconds 30 to 180, every 5 s (BTC15M seconds 630 to 780). This is a declared exception to the 300 s remaining-time gate, because the window is 300 s long.
* **Variants (6):**
  1. Hour pair, oracle BTC15M → trade BTC60M, M = 5¢ or 10¢.
  2. Hour pair, oracle BTC60M → trade BTC15M, M = 5¢ or 10¢.
  3. Quarter pair, oracle BTC15M → trade final BTC5M, M = 5¢ or 10¢.
* **Execution and economics:** as in [protocol 9](PROTOCOL.md).
  * $1 plus a 1¢ allowance; worst price (ask + 0.5¢ + stress)/0.97 inside 15–70¢.
  * Displayed depth ≥ $1 at execution. Reject a rise of more than 3% from the signal ask.
  * Fill on the traded book 5 s after the decision second ends (report 10 s and +1¢ separately).
  * $23.50 start, $5 gross daily cap including reservations held until close + 60 s. Never reset.
* **Settlement:** recorded World outcome of the traded market. The 7–13 Aug BTC5M feed difference is kept as real history.
* **Periods:** same 26 weeks and split as protocol 9 (design ends 14 Sep 08:30 UTC). BTC60M data starts 8 Jul and final BTC5M 1 Aug. Weeks before launch count as zero activity, and no trades are imputed.

## Gates

* **Design screen:** ≥ 60 design fills, positive mean at 5 s and at +1¢, and positive ex-best-5.
* **Later validation:** advance at most three, ranked by +1¢ weekly t. Each must have:
  * ≥ 60 fills;
  * positive weekly mean under +1¢ and under 10 s;
  * +1¢ t > 2.4;
  * positive ex-best-5;
  * no cash exhaustion;
  * one-sided exact weekly sign-flip p ≤ 0.05/3 (and ≤ 0.05/25 across the family slots, for a recommendation).

Changing M, the grid, the oracle band or the pair after seeing results is excluded.
