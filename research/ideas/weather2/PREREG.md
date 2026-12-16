# Pre-registration W2 • weather forecast edge on WXHIGHTEMP • 17 December 2026

Written and frozen before computing any World-price-based EV or profit. Only about two weeks of World history exist, so **any result is preliminary**. A pass could only justify read-only live paper alerts, not trading.

## What was looked at before freezing

* Event list, bucket structure, units. °C: MEX, PTY, YYZ. °F (2-degree buckets): the other 14.
* Book *coverage* at 06:00 local, with no prices compared to any forecast. 93 of 193 settled events have at least one side quoted with ≥ $1 displayed. Displayed depth is almost always exactly $10 per side.
* Forecast-error calibration (`calib.mjs` → `calib.json`), using 1 Oct – 30 Nov 2026 only (before the first World event on 2 Dec), forecast vs METAR local-day max. No World data was used.
  * Open-Meteo previous_day1 (best_match): pooled °F bias +1.4, SD 2.8.
  * NBM NBS 06Z: bias +0.35, SD 2.4.
  * Student-t ν=5 beat Normal and t3/t10 on calibration log-likelihood for both sources, so ν=5 is frozen.

## Rules

* **Truth:** World's `result` on settled events.
* **Entry time τ:** 06:00 local on the event date. Use the first 1-minute book row with τ ≤ ts < τ+5 min, separately for the YES and NO arrays of each bucket.
* **Forecasts.** Both are strictly issued before τ.
  * **R1 (primary): Open-Meteo previous-runs `temperature_2m_previous_day1`, model best_match.** Take the maximum of the 24 hourly values on the local date. These have 24–48 h lead, so they were all issued before the day began. Converted to °C for °C markets. Covers all 17 cities.
  * **R2 (secondary): NBM text (IEM `mos.py`, model=NBS), run 06Z on the event date.** Take `txn` at ftime (date+1) 00Z, the daytime max. The run is published by ~08Z, before 06:00 local in every US zone. Covers the 14 US stations only.
* **Probability model:**
  * Settled integer high T ~ μ + scale·t₅, with μ = forecast + bias_city and scale = max(0.5, SD_city·√(3/5)).
  * bias_city and SD_city are taken from `calib.json` (Oct–Nov). A city needs ≥ 30 calibration days.
  * P(bucket [lo,hi]) = F(hi+0.5) − F(lo−0.5), with open ends to ±∞.
* **Cost per share:** c = (ask + 0.005)/0.97 + 0.01.
* **Bet sizing:**
  * For each bucket and side (YES with p, NO with 1−p) with ask > 0 and ask × askQty ≥ $1: EV = prob − c.
  * Bet the side with the larger EV if EV ≥ **0.05**. At most one side per bucket. All qualifying buckets in an event count.
  * Stake $1. Profit = (win ? 1/c : 0) − 1.
* **Statistics:**
  * n bets, profit per $1, win rate, bet-level t.
  * t clustered by event (per-event summed profit).
  * Halves: event dates 2–8 Dec vs 9–15 Dec.
  * Stress: ask + 1¢.

## Pass criteria (each rule judged on its own; two rules means two tests, so a lone marginal pass is weak)

* n ≥ 30 bets.
* Mean profit per $1 > 0, with event-clustered t ≥ 2.0.
* Mean > 0 in both halves.
* Mean > 0 under the +1¢ stress.

## Reported but not used to judge (no rule selection from these)

* Thresholds 0.02 / 0.10 / 0.15.
* Evening-before entry at 22:00 local on D−1, with R1 unchanged and R2 on the NBS 18Z run of D−1.
* Closed-but-unsettled events (US 10 and 14–16 Dec, not finalized by World on 17 Dec). These are scored against the METAR local-day max and kept separate.
* Depth at the bet's ask, and $/day deployable.
* Staleness:
  * At τ, compare a market-implied mean high (normalized YES mids × bucket centers) with each forecast. Which forecast does the market track: R1 (stale day-1), R2 (06Z NBM), or the look-ahead Open-Meteo latest (`temperature_2m`, not tradeable, reference only)?
  * Also: does the market-implied mean move between 22:00 D−1 and 06:00 D in the direction of the NBM 18Z→06Z revision?

## Result (scored 17 Dec, after freezing; `score.mjs` → `results.json`, `diag.mjs` → `diag.json`)

**Both rules fail, decisively and in the wrong direction.** The model's mean claimed EV was +19–20¢ per share, but realized profit was −35 to −41¢ per $1.

| rule | n bets | events | profit per $1 | win rate | t (bet / event) | 2–8 Dec | 9–15 Dec | +1¢ stress |
|---|---|---|---|---|---|---|---|---|
| R1 Open-Meteo day-1 | 183 | 87 | −34.5¢ | 31% | −3.5 / −3.4 | −23.5¢ | −48.5¢ | −34.1¢ |
| R2 NBM 06Z | 120 | 61 | −41.3¢ | 28% | −4.4 / −4.0 | −44.5¢ | −37.5¢ | −42.1¢ |

* **Every sensitivity variant is negative:**
  * thresholds 0.02 / 0.10 / 0.15: −22 to −43¢;
  * 22:00 D−1 entry: −35 / −40¢;
  * closed-unsettled events scored on METAR: R1 n=59 −37.5¢, R2 n=33 −31.9¢.
* **Where the losses come from.** R1 YES bets on cheap buckets (mean ask 11¢, model probability 26%) won 2 of 83. NO bets won 55% against a model probability of 79%, and lost about −2¢ (R1) and −9¢ (R2) once buckets already exceeded overnight were removed.
* **The forecasts are honest but worse than the market.** December residual SDs after bias correction (R1 2.7°F, R2 2.7°F) match the Oct–Nov calibration. However, the 06:00-local market-implied mean high has an MAE of 1.56°F, against 2.04 for R1 and 1.93 for R2, on the same 66 °F events. Only Open-Meteo's look-ahead "latest" forecast, which is not tradeable, beats the market (1.24).
* **The market maker is not stale.**
  * The market-implied mean moves only ~0.24°F between 22:00 and 06:00, and its move is negatively correlated with the NBM 18Z→06Z revision (corr −0.46). Revisions are small (mean |Δ| 0.42°F).
  * NBM's deviation from the market at 06:00 has weak predictive value for the market's error (slope 0.29, corr 0.17, n=66): not enough to cover a 15–20¢ spread.
  * The market sharpens through the day (MAE 1.38 at 10 h before close).
* **Depth and capacity.** Displayed depth is $10 per side on nearly every quoted bucket (median $10, min $1.85). The rule would have touched ~$120–140 of displayed depth per day across all cities. This is moot because the expected value is negative.

Verdict: **no-go.** Public forecasts (a day-old Open-Meteo forecast or the same-morning NBM) carry no edge against World's WXHIGHTEMP market maker; it is sharper than both. No live alert is warranted.
