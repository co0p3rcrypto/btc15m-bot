# Queue changes and size-separated taker flow

Frozen before computing any signal in this directory on 17 December 2026 UTC. A single November archive from each Binance source was checked for format. World labels have been used extensively. This historical test can reject proposals and set up prospective paper tests, but cannot supply untouched World evidence.

## Observations

Use 26 seven-day weeks from 15 June 2026 08:30 UTC, 17,472 consecutive World BTC 15-minute windows. No overwrites of the forward accounts. Use SHA-256 checked Binance public BTCUSDT aggregate trades on spot and USD-margined futures, plus USD-margined futures bookDepth. A print is a provider aggregate at one price, not necessarily a unique parent order or a unique person. Large and small mean aggregate quote notionals at least $25,000 and less than $1,000. A sweep proxy has at least ten underlying trade IDs. Taker buys are positive. Book depth uses cumulative bids and asks within 0.2% and within 1%. Reject incoherent snapshots, nonmonotone IDs or timestamps, partial intervals and unverifiable days. Keep missing days on the calendar.

Decisions at second 180, 300, 420 or 540. At each checkpoint s use only external observations strictly before s−5. For depth take the latest complete report before that cutoff, no more than 45 seconds old. Look back 120 seconds using the same rule. Use only market windows with both sides synchronized at s, 35–65% midpoint, combined ask premium between zero and four cents. Require a nonwidening traded spread and an unchanged or cheaper offer at s+5. Use that time as the one allowed attempt after that second completes. Buy only if still at or below the s ask at s+10. Also try a two-cent discount required at both checks. All quotes are historical offers. One dollar nominal, reserve $1.01, 15–70¢ effective price after adding 0.5 cents then dividing by 0.97, $5 daily gross loss including pending, $23.50 starting cash, no exit until resolution. Price and depth failures consume the order. No funding or wallet use. Stress one more cent, a further five seconds on every leg and full limit. Combine +5s with two extra cents as a hard stress. Keep zero weeks and do not replenish capital.

## Six hypotheses

Compute trade imbalances as signed notional divided by total notional in the indicated bucket. Depth imbalance is (bid − ask)/(bid + ask) in coin units. Return sign uses spot prices in the same trailing 120 completed seconds, ending at s−6. Signs below indicate the hypothesis direction. Also test its inverse as a control, with the same selection penalty.

1. **Replenishment.** Near depth imbalance changes by at least 0.20 in 120 seconds and ends at least 0.10 on that side. Follow the change.
2. **Concentrated queue.** The current near imbalance magnitude exceeds 0.15 and that direction opposes the imbalance of the 0.2–1% outer band. Follow near depth.
3. **Spot size split.** Large and small spot flows oppose each other at absolute imbalances of 0.25 and 0.10 respectively in the trailing 120 seconds. Require $100,000 large and $10,000 small. Follow large.
4. **Futures size split.** Same as spot with $250,000 large and $25,000 small. Follow large.
5. **Cross-venue absorption.** Spot and futures large flows point in opposite directions at absolute imbalances of 0.25 or higher, with the same large totals as above. Price moved against spot large flow. Follow spot large.
6. **Sweep absorption.** Futures sweep notional at least $250,000, imbalance magnitude at least 0.30. Near depth imbalance of at least 0.10 opposes these sweeps. Follow depth.

## Screening

96 fixed comparisons. Use the first 13 weeks only for ranking, withholding outcomes not released by the split. Require ≥25 fills, positive base, delayed, extra-cent and full-limit means, positive excluding the five best wins, base drawdown ≤$5 and no cash blocks. Rank by lower of extra-cent and delayed means and carry just the best rule to the last 13 weeks. It must pass the same screen plus positive combined stress and one-sided exact weekly sign p ≤0.05 on extra-cent net. Report the all-history maximum across 96 against the maximum in every permutation of signs on 13 paired two-week blocks. This corrects only this family under symmetric independent blocks. No result here overrides adverse transfer or execution evidence.

For the selected candidate, also compare with the existing seven-minute portfolio with a single cash ledger, incumbent priority at tied times, first attempted order even on rejection. Require positive incremental net in both halves and at +5 seconds. Report overlap of signals with the incumbent and behavior in its idle and losing weeks. Recheck using prior-week-only adverse swap premium assumptions. The retrospective best is descriptive only. Do not change the rule if the screen is empty.
