# Pre-registration: mid-window favourite bands where World's main series look underconfident. Written 17 Dec 2026, before any later-period (≥ SPLIT) row was extracted or scored.

**Origin.** On the new 5-minute series (ideas/new5m), logistic calibration of the outcome on logit(mid) had slope 1.1–1.4, about 1.65 at weekends. This sheet asks whether the main series show the same, and whether buying the favourite mid-window beats costs.

**How it differs from earlier work.**
* Pre-registrations 4, 5 and 17 tested the final 30 s or favourites at ≥ 90¢.
* Pre-registration 6 tested the opening minute.
* Pre-registrations 19 and 20 used a Binance fair-value model.
* Pre-registrations 2B and 7A used unconditional chart-price bands at 20/40/60% of the window.

This sheet uses recorded books, regime filters and favourite bands mid-window.

## Exploration (design only, t < SPLIT = 1789374600)
**Files:** extract.mjs → research/data/calib/rows-design.json; explore.mjs → explore-design.txt; scan.mjs → scan-design.txt.

**Slope method.** The slope b comes from the logistic fit up ~ a + b·logit(mid). Here mid = (YES mid + 1 − NO mid)/2 at second s, using mids in [0.05, 0.95] and one observation per window.

Slope ± SE by regime:

| series (spread) | all | weekend | low-vol regimes |
|---|---|---|---|
| BTC15M (1.8¢), s 60–540 | 0.93–1.06 | 0.90–1.18 (1.18 at s 360–420) | v1d low 0.99–1.17 |
| BTC5M (1.5¢), s 30–240 | 1.04–1.08 | 1.04–1.12 | 1.01–1.10 |
| BTC60M (1.9¢), s 2760–3240 (last 15 min only: the cache starts at 2690) | 1.14–1.31 (±0.1) | 1.04–1.38 | wkend∪r30low 1.09–1.33 |
| SOL60M (4.8¢) | 1.30–1.41 | 1.40–1.84 | — |
| XRP60M (5.2¢) | 1.05–1.31 | — | — |
| ETH60M (1.9¢) | 0.99–1.13 | 1.18–1.38 | — |
| HYPE60M (30¢ spread) | 1.36–1.68 | — | — |

Alt 15M series have only 355 labelled design windows each, so their slopes are noisy (≈ 0.6–1.9). Alt 5M series have no labels for the cached :55 windows, so they were not studied.

**Favourite-band PnL.** In the 60–80¢ band at cost (ask₅ + 0.005)/0.97 + 0.01:
* BTC15M is −3 to −7¢ per share at every second and in every regime.
* BTC5M is −1 to −8¢.
* BTC60M is about 0 overall.

**Selection.** The variants below were picked from a scan of about 170 cells: series {BTC60M, BTC5M, BTC15M, SOL60M, ETH60M, XRP60M} × 3 bands × 3–4 seconds × 4 regimes. They are heavily in-sample selected, and the design numbers are optimistic.

## Common mechanics (all variants)
* **Book.** Cached 1 s World books (archive.mjs loadBook). Decision at second s: the snapshot at second s (usable after it ends). It needs a valid two-sided same-slot book.
* **Side.** The favourite: YES if mid ≥ 0.5, else NO. Its price f = mid (YES) or 1 − mid (NO) must be in [lo, hi).
* **Fill.** The favourite's ask at s + 5. Refuse if the ask at s or s + 5 has less than $1 displayed (ask × qty), or if ask₅ > 1.03 × ask_s. Refusals are counted, not retried. One share per window, held to settlement.
* **Cost.** Cost per share = (ask₅ + 0.005)/0.97 + 0.01. The stress case adds +1¢ to the ask. A 10 s fill is reported for information.
* **Regime variables.** These come from Binance BTCUSDT 1 s closes on the minute grid (BTC is used for all series), measured at window open + first studied second (60 s for 15M, 2760 s for 60M).
  * v30 = RMS of 1-minute log returns over the previous 30 minutes.
  * v1d = RMS over the previous 1,440 minutes.
  * Weekend = Saturday or Sunday UTC at window open.
  * Thresholds are frozen from design BTC15M terciles: v30/v1d < 0.656 ("r30 low"); v1d < 3.81e-4 ("v1d low").
* **Labels.**
  * BTC15M: outcomes().
  * BTC60M: world-box.json.
  * SOL60M: world-new-a.json.

## Variants (k = 4)
| id | series | entry second s (fill s+5) | favourite mid band | regime filter |
|---|---|---|---|---|
| V1 | WXBTC60M | 3000 (10 min left) | [0.70, 0.85) | weekend OR v30/v1d < 0.656 |
| V2 | WXBTC60M | 2880 (12 min left) | [0.70, 0.85) | weekend OR v30/v1d < 0.656 |
| V3 | WXSOL60M | 2760 (14 min left) | [0.70, 0.85) | v1d < 3.81e-4 |
| V4 | WXBTC15M | 360 | [0.60, 0.75) | weekend |

## Gates (Protocol 9 style)
* **Design screen:** ≥ 60 fills, base mean > 0 and +1¢ mean > 0.
* **Later pass (SPLIT to END):** all of the following.
  * ≥ 60 fills.
  * Base mean > 0 and +1¢ mean > 0.
  * Weekly t of +1¢ PnL > 2.4. Weeks are 7-day blocks from SPLIT, including empty weeks.
  * Exact one-sided sign-flip p on the weekly +1¢ sums ≤ 0.05/4 = 0.0125.

The 10 s result, ex-best-5 and hit rate are reported. A pass would justify paper observation only. Any live use would also break the current ≤ 70¢ entry cap.

## Design results (score.mjs design; all pass the screen, but they are in-sample)
| id | fills (refused) | hit | avg cost | base | +1¢ | 10 s | +1¢ weekly t | sign-flip p |
|---|---|---|---|---|---|---|---|---|
| V1 | 86 (5) | 94.2% | 0.834 | +10.75¢ | +9.72¢ | +10.67¢ | 2.36 | 0.027 |
| V2 | 107 (11) | 86.0% | 0.836 | +2.35¢ | +1.32¢ | +3.04¢ | 0.37 | 0.36 |
| V3 | 79 (7) | 89.9% | 0.850 | +4.88¢ | +3.85¢ | +5.31¢ | 1.02 | 0.22 |
| V4 | 364 (164) | 74.2% | 0.718 | +2.35¢ | +1.32¢ | +1.93¢ | 0.53 | 0.30 |

**Prior: expect fail.** BTC15M and BTC5M are essentially calibrated, and the BTC60M/SOL60M slopes of about 1.2–1.4 only roughly offset a 3–5¢ cost.

---
## Result: later period (SPLIT 14 Sep → END 14 Dec 2026), scored once with score.mjs later and appended afterwards
| id | fills (refused) | hit | avg cost | base | +1¢ | 10 s | +1¢ weekly t (13 wk) | sign-flip p | verdict |
|---|---|---|---|---|---|---|---|---|---|
| V1 BTC60M s3000 70–85 quiet | 158 (17) | 74.7% | 0.864 | −11.67¢ | −12.70¢ | −11.82¢ | −4.79 | 0.999 | FAIL |
| V2 BTC60M s2880 70–85 quiet | 197 (12) | 76.1% | 0.866 | −10.46¢ | −11.49¢ | −9.75¢ | −3.50 | 0.999 | FAIL |
| V3 SOL60M s2760 70–85 v1d low | 54 (6) | 75.9% | 0.855 | −9.57¢ | −10.60¢ | −11.12¢ | −1.59 | 0.94 | FAIL |
| V4 BTC15M s360 60–75 weekend | 658 (158) | 67.6% | 0.713 | −3.65¢ | −4.68¢ | −4.35¢ | −1.94 | 0.97 | FAIL |

All four fail, and every one is significantly negative or close to it. The design profits, for example V1's 94% hit rate, were selection noise.

**Post-hoc diagnostic** (slopes-later.mjs → slopes-later.txt). This informs no trading decision.
* Later slopes: BTC15M 1.00–1.02, BTC5M 0.99–1.01, BTC60M 0.99–1.01.
* Weekend slopes: BTC15M 0.99–1.10, BTC60M 1.10–1.20.
* Alt 60M slopes stay at 1.11–1.15 overall and 1.2–1.46 at weekends (XRP, ETH). Even there, the favourite band lost money, because spreads and fees cost more than the underconfidence pays.
