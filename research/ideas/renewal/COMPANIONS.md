# Companion protocol

All 26 historical weeks have been inspected. These are exploratory tests. Keep the four-cent delayed rule unchanged and give it exclusive priority whenever its spot signal fires, even if no quote qualifies. In every other market consider one pre-specified companion at second 300. Require a four-cent improvement at 305 and 315, enforce the same single $23.50 account, $1 plus overhead, and $5 daily budget. Reprice at full limit and check an independent five seconds of further latency. No trading based on whether the week will be idle. Identify idle weeks only after replay. Track lost primary fills and funding blocks. No annualization or live trading.

Tests use spot relative to the preceding 60-second mean. Try a two-change recent fade, first breakout continuation, older repeated-crossing fade with renewed pullback, no-cross trend pullback, quiet inside-band fade of the expensive World side, countertrend extension, spot versus World disagreement, and a large move in the World midpoint unsupported by spot. Also compare a trailing seven-day primary inactivity gate for each. Only prior settled primary fills may affect that gate. Report all variants. A useful addition should improve the total and both halves, be positive on idle weeks and under full-limit and delayed scenarios, preserve primary fills, and avoid cash blocks. No independent validation is implied.

## Follow-up

The older crossing pullback with seven-day inactivity passed the exploratory screen on only six added trades. Check inactivity windows of 3, 5, 7, 10 and 14 days and price improvements of 2–5 cents. Keep the primary unchanged. Define inactivity using only timestamps of settled standalone primary paper fills, regardless of companion results. The slow replay samples both fills at second 320, with original decision reservations. Compare incremental P&L against the corresponding primary scenario. Test two additional mechanisms during a seven-day gap. Follow spot after two crossings when the return since second 270 agrees with the excursion, and fade a failed single breakout when price has moved back toward the opening mean by 1.5 bp. Combine with the original retreat rule only in disjoint markets. Report all results.

## Cold start correction

The first pass treated missing history before June 15 as inactivity. This allowed two trades before seven days were observable, including a 4.66 winner, larger than the whole gain. Require a complete observed lookback from START for any gap rule. Prior results are superseded. A gap measures paper fills, not missing markets. Add a separate test for crossing reversals during quieter regimes measured with a narrower 0.75 bp band, and higher-volatility regimes with a wider 3 bp band. Also test a volatility-scaled band of half the trailing 30-minute standard deviation of one-minute returns bounded between 0.75 and 4 bp. Use only completed pre-open returns. Keep the original three crossings and final 30-second rule. Test both continuously and gated, without changing primary priority.

## Combined fallback

Combine the first-crossing continuation and older repeated-crossing pullback, whose market definitions are disjoint. Compare 3, 5, 7, 10 and 14 days of observed inactivity with discounts from 2–5 cents. Report the seven-day, four-cent result first. Also test following or fading the preceding 15-minute BTC trend on an opposing 30-second pullback, and fading a spike in 30-second aggressive volume against the opening direction. Use a two-thirds threshold on signed versus absolute per-second net flow. This is a proxy for concentration rather than total traded volume.

## Robustness and reproduction

The combined fallback qualifies for exploratory follow-up. Replay the primary unchanged with only companions subject to 10, 15, 20 and 25 seconds after trigger. Charge an extra raw cent with the same four-cent ceiling. Test losing the largest two additional winners. Compute an exact paired sign-flip diagnostic over nonzero weekly gains under sign symmetry. There is no adjustment for previous searches. Treat all results as retrospective.

From the repository root run node research/ideas/renewal/panel.mjs then node research/ideas/renewal/companions.mjs with the archived World and Binance data, then node --test research/ideas/renewal/companions.test.mjs. The panel is a generated local cache. The seven-day gate is measured from settlements in the standalone paper benchmark. The account ledger can block entries independently. No oversampling or missing-price substitution.

## Corrected results

Of 40 exploratory variants, the seven-day combined fallback added 10 trades, six winners. Its four newly active weeks gained 2.871283 CASH in total. Another trade during an already active week lost 1.01. Both halves improved (+0.428784 and +1.432499). Average weekly profit rose from 1.391789 to 1.463377, drawdown stayed 3.03, and losing weeks increased from three to four. At full limits average weekly profit increased from 0.916886 to 0.947009. Charging just the companion an extra cent and enforcing the ceiling left 0.416447 incremental total. Missing its two largest winners would cost 0.992693 relative to the primary. Paired p = 0.28125 before multiple comparisons. The six remaining idle weeks include periods with sparse books. This is a paper candidate only. No prospective rules changed.
