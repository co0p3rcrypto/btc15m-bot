# Pre-registration W1 • weather dead buckets • 16 December 2026

Frozen before computing any price-based result for WXHIGHTEMP.

Inspected beforehand:
* the series list and bucket structure;
* one settled event's 5-minute quotes (Mexico City, 14 Dec);
* the definitional match between World's winning bucket and the local-day METAR maximum (`settle-check.mjs`). It matched 156 of 161 events once 6-hour maximum groups are counted. Of the 5 mismatches:
  * 3 settled above the METAR maximum;
  * 1 was a single bad 68°F report (Chicago, 6 Dec);
  * 1 came from an off-hour report carrying whole-degree Celsius only (Atlanta, 9 Dec).

## Idea

A day's high can only rise. Once the station has reported a temperature above a bucket's upper edge, that bucket cannot win, so its NO pays $1. If World's quotes lag the observations, NO is buyable below that value. The rule makes no forecast.

## Rules

* **Day:** the event's local calendar day, from close − 24 h to close (World closes at local midnight). Stations and units come from the event metadata.
* **Observed maximum M(τ):**
  * Use only reports whose observation time is within the day and earlier than τ − 10 minutes, allowing for publication.
  * °F markets: only reports with a tenths T group, converted to °F and rounded half up.
  * °C markets: the main temperature group in whole °C.
  * A level counts only once two reports at or above it exist (no single-report spikes). Six-hour maximum groups are not used.
* **Dead bucket:** a bucket with upper edge hi ≤ M − 1 − margin. Margin m ∈ {0, 1} in the market's unit. These are the two variants.
* **Entry:**
  * At the first whole minute at which a bucket becomes dead, buy its NO at the next minute's displayed NO ask.
  * Requires depth ≥ $1 at that ask and a worst price (ask + 0.5¢)/0.97 ≤ 0.97.
  * Pay $1 plus a 1¢ allowance. If NO is not yet quoted, re-check each later minute until close. Each bucket is entered at most once.
  * No daily cap, because the outcome does not depend on direction. Every trade is reported.
* **Report:**
  * trades, wins, losses (each loss individually), mean profit per trade, total P&L at $1 per trade;
  * the median minutes between M first exceeding the bucket and World's NO ask first reaching ≥ 0.97;
  * a +1¢ stress, and a version that waits 10 more minutes.
* **Sample:** every settled event saved by `fetch-weather.mjs` (2–15 Dec 2026). The period is short. A pass here can only justify live paper observation with the read-only recorder, not trading.
* **Pass:**
  * ≥ 40 trades;
  * zero or one loss;
  * mean profit ≥ +2¢ per trade after +1¢ stress;
  * positive in both halves of the event dates (2–8 Dec and 9–15 Dec).

## Result (scored 16 Dec, 190 settled events)

**Fail:** 1 trade at margin 0 and none at margin 1, against the 40-trade gate.
* 775 buckets became dead under the margin-0 rule. In 761 of them World's market maker withdrew the NO quote instead of leaving it stale, leaving only a ~6¢ stub ask on the losing side.
* One genuine lag: Toronto, 7 Dec, 13°C bucket. Overnight readings had already passed 13°C, but the NO ask fell to 11–20¢ for about 40 minutes, and NO won.
* Market scale: about $37 traded in total across all 190 events, about $10 of displayed depth, and 15–20¢ spreads. Some asks exceed $1.
* Settlement matched the local-day METAR maximum in 185 of 190 events (`settle-check.mjs`).
