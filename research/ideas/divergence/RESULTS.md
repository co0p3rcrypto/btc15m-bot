# RESULTS — World vs Polymarket divergence on settled markets (2026-12-17)

Rule: PREREG.md (written before any price-vs-outcome calculation). Verdict: **FAIL / no edge found.**
World's quotes follow Polymarket's price closely enough that a real gap of 4¢ or more after costs almost never
showed up. The few signals were Polymarket data glitches, and they lost money.

## Coverage
| step | count |
|---|---|
| World series checked (excluding up-or-down) | 87 |
| Long-dated World events with at least one finalized outcome | 40 |
| ...with a resolved Polymarket counterpart (Fury-Joshua excluded before testing) | 33 events, 698 finalized World outcomes |
| Outcomes matched to a Polymarket outcome | 622 (unmatched: 57 Open golfers, 19 Wimbledon players, which Polymarket did not list) |
| Matched outcomes with World book history | 558 |
| 6 h snapshots with both World and Polymarket prices | 13,270 |
| ...after guards (Poly 1–99¢, Poly volume ≥ $10k) | 8,374 |

Events: F1 GP winner ×14, Wimbledon M/W, Tour de France, The Open, World Cup, MLB, MLS Cup (16 eliminated
teams), LeBron's next team, Fed Oct/Dec, House/Senate/Balance of Power, ME/NC/TX Senate, CA governor, LA mayor,
Nobel Peace.

Data caveats:
- World price history often starts well after `openTime`. For example, MLB opened 2026-03-26, but history starts
  2026-10-05; MLS history starts 2026-11-05. So the panel mostly covers each market's final weeks.
- `clob.polymarket.com/prices-history` now returns 410. I used `data-api.polymarket.com/v2/prices-history`
  instead. It has 1 h buckets only for recent markets, so I used 6 h buckets (a point sample at T, no look-ahead).
- World `askQty` is small, about 10–100 shares at the top of the book.

## How far World is from Polymarket (all usable snapshots)
- World YES ask − Polymarket price, 5/25/50/75/95th percentiles: −1.1 / +0.1 / +0.9 / +1.9 / +3.9 ¢.
- Best-side edge after costs, 1/10/50/90/99th percentiles: −5.1 / −3.8 / −2.8 / −1.5 / 0.0 ¢.
- A positive edge after costs appeared in 8 of 31 events with usable snapshots. Leaving out the Dutch GP glitch
  below, the largest was 3.9¢ (Qatar GP, one snapshot). The rest were ≤ 2¢ (Balance of Power, Senate control).

## Pre-registered test (one bet per outcome, first signal)
Same 6 bets at X = 4¢, 8¢ and 12¢:

| X | n | events | total P&L / share | mean | win rate | naive t | event t |
|---|---|---|---|---|---|---|---|
| 0.08 (primary) | 6 | 1 | −0.137 | −0.023 | 1/6 | −0.14 | n/a (1 event) |
| 0.04 | 6 | 1 | −0.137 | −0.023 | 1/6 | −0.14 | n/a |
| 0.12 | 6 | 1 | −0.137 | −0.023 | 1/6 | −0.14 | n/a |

- EARLY (closed before 2026-10-01): all 6 bets. LATE: 0 bets.
- Series in the alert's DIVERGE_SERIES list: 0 bets. With 2¢ extra cost per share: −0.257.
- Fails pass criterion 1 (n ≥ 20 across ≥ 5 events) and criterion 2 (P&L > 0). **FAIL.**
- All 6 bets come from one snapshot: the Dutch GP, 2026-08-18 00:00 UTC. Polymarket had just listed the
  market and showed 0.495 for every driver, which is the empty-book placeholder. It fell to real levels
  (0.10–0.16) by 12:00. The gap was a Polymarket data artifact, not World lagging.

## Exploratory, not pre-registered (weaker)
Hourly check on the 144 outcomes that closed on or after 2026-10-01 (29,609 usable hours; Polymarket's first
24 h dropped as placeholder). 2 hits at ≥4¢, both in the Qatar GP at 2026-11-25 04:00. A 2-hour Polymarket
spike (Russell 0.08→0.25→0.15, Verstappen 0.40→0.53→0.395) that World correctly ignored. Both lost:
−0.51/share in total.

## Resolution mismatch (rule-wording risk)
0 of 622 matched outcomes (0 of 33 events) resolved differently on World and Polymarket. This includes the
party-to-candidate mappings (ME/NC/TX Senate) and Balance of Power. On this sample the wording risk was nil,
but every pair here was checked by hand. Pairs the alert's automatic matcher would mis-pair are not tested.

## Deviations from PREREG
- Polymarket buckets changed from 1 h to 6 h before any outcome analysis (noted in PREREG).
- No change to the tested rule. The hourly check and the placeholder filter are exploratory only.

## Files
- Scripts: `lib.mjs`, `inventory.mjs`, `markets.mjs`, `polysearch.mjs`, `pairs.json`, `match.mjs`, `fetch.mjs`,
  `analyze.mjs`, `hourly.mjs`. Outputs: `results.json`, `hourly.json`.
- Data (gitignored): `research/data/divergence/` (`matches.json`, `panel.csv`, `bets_{4,8,12}.csv`,
  `hist_*.json`, `cache/`).
