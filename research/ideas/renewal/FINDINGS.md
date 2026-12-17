# Recrossing research, December 17

All dollar figures are simulated CASH at $1 stake with $0.01 overhead, $23.50 starting balance, $5 daily gross budget and a 70-cent maximum effective price. Historical bids, asks and size are synchronized World snapshots. DFlow execution remains unverified.

| Rule | Weeks | Trades | Mean per week | Full cap per week | Max drawdown |
|---|---:|---:|---:|---:|---:|
| Strict baseline | 26 | 209 | 0.87 | 0.19 | 13.70 |
| Half retracement | 26 | 34 | 0.16 | 0.08 | 3.24 |
| Signed spot flow | 26 | 71 | 0.05 | -0.19 | 7.44 |
| Matched Polymarket control | 18 | 115 | 0.44 | -0.06 | 7.75 |
| Polymarket confirmation | 18 | 68 | 0.53 | 0.20 | 7.07 |
| Three acceptable quotes | 26 | 165 | 0.92 | 0.28 | 6.89 |
| Four cents cheaper at 305 and 315 | 26 | 47 | 1.39 | 0.92 | 3.03 |

The last row was selected after examining the archive. The order must qualify at second 305 and again at second 315. It does not require an uninterrupted discount. Both checks compare the traded side with the second-300 ask. Second buckets are used only once complete. Neither later snapshot informs the signal at second 300.

The selected row gained 36.18652 over 26 weeks, including 10 idle, 3 losing and 2 at or above 6. First half 0.51 weekly, second half 2.27. Removing the five best wins leaves 0.84 weekly. Pairing against strict in 13 two-week blocks gives one-sided p 0.177, or 0.602 after the 96 discount and lag comparisons alone. Other searches add selection risk. The two historical halves had usable decision and arrival quotes for 101/210 and 273/299 signals respectively. No missing quote was imputed as a fill. Missing history can explain part of the inactivity.

Stress scenarios reuse the same outcomes. Across 2,000 random paths per case, additional delay 8–12 seconds with 10% missed orders yielded median 0.96 weekly. Requiring uninterrupted quotes, charging full cap and missing 20% of winners and 10% of losers yielded median 0.41. These are execution assumptions, not probabilities of future success.

The first 14 markets on Dec 17 UTC produced no qualifying signal. Dec 14–16 was already seen. No independent profit claim. See FORWARD.md for the prospective protocol.

## Reproduce from repository root

Use Node 24 with the existing local historical archives. Run each script with node research/ideas/renewal/ followed by its filename.

1. intraday.mjs fetches the fixed 14-market spot window. filters.mjs needs this cache and historical Polymarket, spot flow and books.
2. timing.mjs, jitter.mjs, walk.mjs, duration.mjs, challenge.mjs, coverage.mjs and placebo.mjs use historical files. duration.mjs reads walk.json. coverage.json columns are raw signals, synchronized decision quotes, eligible decisions, available five-second quotes after eligible decisions and raw four-cent improvements.
3. paths.json keys encode decision jitter, adverse misses, discount in dollars and full-cap pricing. challenge.json keys encode continuous quotes and adverse misses. Fixed-fill cost diagnostics hold accepted orders constant. The delayed challenger also replays the account at the full cap.
4. forward.mjs fetches and caches only closed prospective markets. Runs are manual and read-only with respect to trading.

## Controls and concentration

Keeping the four-cent discount and timing unchanged, fewer than three changes with a recent excursion lost 0.90 weekly, at least three changes without a recent excursion lost 0.36, and neither condition lost 0.89. Two controls ran into insufficient cash. Different trade counts and market conditions confound the comparison. The selected combination won 32/47 with a mean modeled price of 40.29 cents. Twenty of the 47 trades occurred in the last two weeks. All tests use the same historical sample.

## Reused checkpoint

The additional second-315 quote fetch in reused.mjs matched the stored decision and trigger asks. Of seven discounted triggers, five passed at execution. Three won. Net was +2.226311, or +1.412686 at the full cap. This is the same 63.5-hour sample used in the earlier audit and must not be counted as a new validation.
