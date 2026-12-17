# Stability across three consecutive observations

Exploratory follow-up to the clock sensitivity audit. Historical data reused. Do not alter paper accounts. Test the existing seven-minute portfolio with a more conservative trigger. Require the same rule, decision checkpoint and side at the most recent observation and at least one of the preceding two seconds. Also test agreement at all three. Use the smallest limit among agreeing signals and reject if the latest trigger exceeds that limit. Earliest qualifying checkpoint only, including refused orders. Hold the original spot features fixed. Never use a later quote to trade earlier.

Repeat at offsets 0–2, 1–3 and 2–4 seconds. Require ≥50 fills per replay, positive net in both halves and at extra cent, full limit, additional five seconds, median and upper-decile historical premium, maximum drawdown ≤$5 and no cash blocks. Include calendar weeks with no trades. Compare to the unfiltered portfolio acting at the same last observation. Retain only if the median cost result improves at all three alignments. This is a robustness test, not independent confirmation.

## Result

Reject both confirmation variants. At the first alignment, agreement in two of three observations produced 93 simulated purchases and $1.221 per week, with a $4.47 drawdown. Requiring all three produced 60 purchases and $1.025 per week, with a $3.22 drawdown. Both passed at this one alignment only. Shifting everything by one further second gave median premium results of −$0.111 and −$0.013 per week and drawdowns above $8. At the final alignment both lost under five seconds of additional latency. No parameter was promoted.

Run `node research/ideas/delivery/confirm.mjs` to regenerate [the complete replay](confirm.json). Values in the median and upper-decile scenarios use 22 weeks after the four-week burn-in. Base means use 26 weeks.
