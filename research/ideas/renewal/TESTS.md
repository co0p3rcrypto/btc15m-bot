# Recrossing filters

Exploratory comparisons on already inspected history. Keep the original strict order unless stated. Compare each individually, using the same dates for its control. Do not select a portfolio by adding returns. Skip the Dec 14–16 checkpoint for development. First new check Dec 17 00:00–03:30 UTC, with a later settlement check. No tuning from that check.

- Reversal. Latest excursion has given back at least half its peak distance from the pre-open reference.
- Flow. Last 30 seconds of signed Binance BTC aggressive volume favor the fade.
- External. Median Polymarket Up trade probability over seconds 261–290, at least three observations, matching strike within one cent. Require fade probability above effective World cost including overhead. Also check agreement with flow. Paired control requires same data coverage.
- Execution. Require the arrival to be at least 1 cent cheaper than decision, or independently require 3 consecutive qualifying quotes ending at arrival. Latter is an execution simulation with no retroactive fills.
- Additional tests. Avoid oversized breakouts by requiring latest excursion to stay inside the previous 270 seconds' absolute range. Test a ceiling of 45 cents effective at decision and an independent filter requiring a stable spread (at most 5 cents on traded side). Test a 2.50 daily loss budget independently.

Score identical fills at full cap and an extra cent (diagnostic), and separately simulate ten seconds and an extra cent enforcing limits. Full-cap prices use the actual tighter cap where applicable. Historical books cannot establish DFlow availability. All new comparisons are exploratory.

## Exploratory follow-up after the single-filter results

Combine persistence with a one-cent improvement and separately with the range check. Also test a causal wait. Observe the first run of three affordable quotes after the signal by second 330 and then submit once with a new five- or ten-second delay. Keep the original price ceiling and the new decision price, whichever is lower. No retry. Test with and without a penny of improvement required during the wait. Report all results. The intraday window has no signals and cannot validate any variant.

## Timing robustness

Test minutes 4 through 9 separately, plus the first qualifying minute across 4–9 and 5–9. Count crossings from market open and keep the same last-30-second rule. Apply strict and one-cent-better caps. No intra-market retry. Report every timing and stress result. This is a search on reused history.

## Local sensitivity

Compare second 300 with shifts of ±1, ±5, ±10 and ±15 seconds. Recompute the signal at each instant. Test both price caps. In addition replay the original second-300 signals under delays 1 through 20 seconds, holding the entry signal fixed. Use the ledger's five-second path only for the correct snapshot and check that all decisions remain inside the time gate and that no settlement occurs between decision and fill for these nonoverlapping markets. Delay sweep uses decision-time reservations. No selection by best delay.

## Randomized execution

Use 1,000 reproducible simulated execution paths per case, shared across both caps. Uniform integer latency 5–10 seconds, 10% independent rejection, and a separate adverse case with 20% of eventual winners missed versus 10% of losers. The latter uses outcomes solely as a sensitivity analysis. Compare displayed and full-limit fills with full bankroll replay. Separately randomize decision seconds among 295, 299, 300, 301, 305. Percentiles describe execution scenarios on fixed history, not confidence in future profit.

## Deeper discounts

Repeat the same scenarios with two, three, four and five cents required improvement. Record all, including sparse candidates. Use integer cents of raw ask improvement. Full-limit simulation charges the cap after verifying displayed depth and eligibility. Test an expanding weekly selector among 0–5 cent discounts, requiring at least 30 past fills, maximizing past full-limit net less half maximum drawdown. Use only prior closed weeks with a one-week embargo. Compare to fixed one cent in weeks 14–26.

## Duration and attribution

For the original five-second arrival, observe the discounted quote first, then allow an additional 1, 2, 5 or 10 seconds to execute once. Retain the initial decision cap less discount. Never substitute a later price for a missed fill. For each discount report day concentration, outcome-side contributions and first-half results. The earlier Dec 14–16 checkpoint is reused for description only.

## Lag sweep and multiple comparisons

The extra ten seconds looked strongest post hoc. Check every integer extra lag 0–15 across all six discounts. Compare against original by jointly flipping signs of paired weekly differences in 13 adjacent two-week blocks. Enumerate all 8192 patterns and use maximum mean gain across all 96 variants. This controls only this grid under block sign symmetry, not prior searches. Report raw and grid-adjusted results, plus full-cap replays.

## Challenger robustness

Keep the selected 4-cent / 10-second additional delay unchanged. Resample execution with actual second-305 trigger, extra latency uniform 8–12 seconds, same original cap, and 10% missed fills. Also stress 20% missed wins with 10% missed losses, and separately require continuous quote availability. Do not use these results to change the forward rule.

## Negative control

Hold decision time, discount, execution and ledger fixed. Compare the challenger to fading the most recent side with (a) a recent crossing but fewer than three changes, (b) at least three changes but no recent crossing, and (c) neither. These groups differ in frequency and market conditions. Compare cash returns per trade as well as overall P&L. No selection of a new rule from these controls.
