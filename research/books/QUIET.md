# Pre-registration 20 • seasonal volatility fair value, all and quiet slots • 16 December 2026

Frozen before computing any World signal or payoff for these rules. Inspected beforehand, using Binance only, in the design period:
* how many windows have a rolling slot ratio r ≤ 0.85: 2094 of 8160;
* whether r forecasts the window's realised-to-trailing volatility ratio. Realised medians are 0.87, 0.91, 0.97, 1.11 and 1.28 across r bands <0.85, 0.85–1, 1–1.15, 1.15–1.3 and ≥1.3.

Pre-registration 19 (same model, r ≥ 1.3 only) had already been scored and failed its sample gate. This sheet is the broad and opposite version, chosen after that result. The second half remains a chronological validation set, not an independent experiment.

## Rules

* r, width, fair value and side choice exactly as the seasonal fair-value rule of [pre-registration 19](BELL.md):
  * fair YES = Φ(ln(S_now/S_open) / (σ30 · r · sqrt(minutes to close − 40 s)));
  * buy the side with fair − (worst + 1¢) ≥ 5¢ at second s;
  * r needs at least 10 prior same-class days.
* **Variants (4):**
  * all windows, s = 120;
  * all windows, s = 300;
  * windows with r ≤ 0.85, s = 120;
  * windows with r ≤ 0.85, s = 300.
* Economics, split and gates unchanged from protocol 9 and pre-registration 19:
  * ≥ 60 design fills, positive base and +1¢, ex-best-5 > 0;
  * at most three finalists by +1¢ t;
  * later: +1¢ and 10 s positive, t > 2.4, p ≤ 0.05/3, ex-best-5 > 0, no exhaustion;
  * family p ≤ 0.05/25.
