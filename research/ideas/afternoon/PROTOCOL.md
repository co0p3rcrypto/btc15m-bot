# Has the day's maximum already occurred?

17 December UTC. Earlier weather work evaluated already exceeded buckets and early forecasts. Those results were poor. This proposal uses only station observations to predict how much further the temperature will climb and whether it has peaked. The same two weeks of World events were used by the earlier studies. One Atlanta day was inspected at 15:00 for quote format, stale sides and settlement fields. No claim of fresh validation. Never use current-day forecasts reissued after a decision.

## History and prediction

Use 17 World locations over the two complete local weeks 2–15 December 2026, 238 city-days. Keep unresolved markets in the opportunity set, with outstanding capital reserved. Use archived METAR reports strictly before the local decision minus 20 minutes, and stress at 40 minutes. Remove corrections and conflicting readings at the same station and observation time. Report time is a proxy for availability. Fahrenheit markets require the higher precision temperature group. Include the six-hour maximum if its complete interval is in the local day. Convert the maximum to market units and round to nearest integer with ties upward. No outcome label in the prediction stage.

At the same clock time and station, build a seasonal reference sample from October through February, beginning October 2019 and ending November 2026, before any traded days. Require at least 18 distinct report hours to label a full day. To predict require reports in ≥ 7 hours so far, most recent report no more than 100 minutes before the delayed cutoff and a reading 90–210 minutes before the latest reading. Derive the amount by which the full day's recorded high exceeds the running high in market units. Retain the 40 nearest days to the decision by Euclidean distance in five features. Divide the following by their scales before computing distances.

* Distance below the maximum to date in °C / 1.5.
* Change over approximately two hours in °C / 2.
* Hours since the latest observation of the maximum, clipped at six / 3.
* Most recent temperature in °C / 8.
* Days either side of the December solstice / 60.

For each bucket, compute the fraction of analog increases that place today's high in the bucket, adding one pseudo-hit and one pseudo-miss. The NO probability is the complement. At least 120 training days per station and checkpoint. Outcomes for trading always come from World.

## Fixed tests

1. Buy YES on the bucket containing the running high when the last reading is at least 1°C below it.
2. Buy YES on a higher bucket while still warming by at least 0.5°C over the most recent two hours.
3. Buy NO on the running-high bucket when still warming by at least 0.5°C.

At 13:00, 15:00 and 17:00 local time, evaluated separately. Require forecast minus effective ask with 1% overhead ≥ 0.06 or ≥ 0.12. Eighteen comparisons. Pick the largest edge, breaking ties by ticker, before execution. No retry. No two legs on a city-day. No positions above $1 nominal, no use of unsettled winnings. Require an observed ask with $1 of displayed size in the most recently completed minute at the decision and one minute later. Reject crossed bids. A missing bid is allowed because this is held to settlement. No stale fallback. Count a separate two-sided-only case. Refuse any price above the original ask. Use one-cent effective additional cost and, separately, two minutes' delay. Require at least five minutes left and 15–70¢ effective price at both checks, computed as (ask + 0.005 + stress)/0.97. Reserve $1.01 from decision to refusal or settlement. Release at the latest of recorded update +60 seconds, published close +60 seconds and scheduled close +60 seconds. If unresolved at the metadata snapshot keep the reservation and report its maximum loss. Use $23.50 cash and $5 UTC daily gross loss cap including pending reservations. No imputed prices, live account, leverage or order endpoints.

Two weekly buckets by local event date, without resetting capital. Report unresolved, rejected and absent prices. Even a provisional lead requires 15 settled entries, no unresolved trades, both weeks profitable, positive after one more cent, extra minute, longer report lag and removing the largest two wins, no cash blocks and drawdown ≤$5. Two weeks suffice only to reject or warrant additional recording. These are not executable quotes. Do not pool the weather profit with BTC without a shared account.
