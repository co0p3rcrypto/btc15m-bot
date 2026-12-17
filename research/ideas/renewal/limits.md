# Independent trigger and fill discounts

Keep primary and spread-protected breakout decisions. Test requiring 2–5 cents of improvement at second 305 and a separate 2–5 cents at second 315. Also test 310. Change only one leg per trial. Compare against the existing four/four and two/two combination at 315. Require gains after removing the best incremental week, positive gain in both historical halves, better full-limit net, no increase in drawdown or funding blocks. Reused data only. Include the partial week. Never select using the realized execution quote before placing a simulated order.

## Spot movement veto

After the limit tests failed, use the original entry rules and skip trades when signed BTC movement exceeds a threshold in the adverse or favorable direction. Test lookbacks 5, 15, 30 and 60 seconds ending at second 305, thresholds of 1, 2, 4 and 8 basis points. Apply to primary, breakout or both. Use the same screen and joint two-week sign-flip diagnostic.

Only the breakout veto for adverse moves over one basis point from second 290 to 305 passed. $52.410428 total on 72 trades, versus $50.593985 on 77. Removing the most favorable incremental week leaves $0.806443 improvement. On the previously added windows outside the original 26 weeks the change lost $0.593305 relative to the benchmark. Maximum-gain sign flips across 160 settings group adjacent weeks in pairs with the final partial week attached to the final pair. Adjusted one-sided p = 0.956665 under joint sign symmetry. No independent evidence of superiority. The five-second variant uses the second-310 quote with the same reservation at 306. All fills are well inside the time gate. Run node research/ideas/renewal/limits.mjs after the LONG.md caches are available. No live changes.
