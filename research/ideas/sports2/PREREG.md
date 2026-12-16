# PREREG — sports2 (World college / tennis / combat game-winner markets)

Written 2026-12-17 before any outcome or profit was computed. Before this point I checked only data availability:
book presence at T-5 min, depth, spread, and which ESPN fields exist. I did not look at `result` or ESPN winners.

## Data
- World: every past event in WXNCAAMBB, WXNCAAFB, WXATPMATCH, WXWTAMATCH, WXUFCFIGHT, WXBOXING. Two binary markets per event (one per side), with YES and NO 1-minute books from start−6h to start+10min (`fetch-world.mjs`).
- ESPN: scoreboards for college basketball (groups=50) and football (groups=80, 81), matched to World by start within ±3h and both team names (`match.mjs`). For matched games, the summary gives the DraftKings pickcenter moneyline (open and close) and `winprobability[0]` (ESPN WP at the first play) (`fetch-espn.mjs`).
- Seen at availability check: books are a fixed bot quote with a 1.5¢ spread and exactly $10 on the ask, present for the full 6h window.

## Entry and cost (all tests)
- Quote time: the last 1-minute snapshot with ts in [start−7min, start−5min].
- Routes to back side X: buy YES on X, or buy NO on the other side. Use the cheaper ask; it needs ask>0 and ask·askQty ≥ $1.
- Cost per $1-payout share: c(a) = (a+0.005)/0.97 + 0.01. Stress: c(a+0.01).
- Profit per $1 staked: 1/c − 1 if X won, else −1. Flat $1 per bet, at most one bet per game.
- An event is settled when exactly one of its two markets has result=yes and both are finalized. Anything else is excluded.

## Variants (k = 6 in total; Bonferroni α = 0.05/6 = 0.0083)
Reference tests on college games (WXNCAAMBB + WXNCAAFB pooled). For each side, edge = fair(X) − c(ask_X). Bet the side with the larger edge when edge ≥ E and 0.05 ≤ c ≤ 0.95.
- **V1:** fair = DraftKings close moneyline, no-vig (multiplicative); E = 0.03.
- **V2:** as V1, with E = 0.06.
- **V3:** fair = DraftKings OPEN moneyline, no-vig, E = 0.06. This is strictly ex-ante. V1 and V2 use the close, which a live bot would read about 5 min before start; the close is a slight look-ahead.
- **V4:** fair = ESPN winprobability[0] (home WP; away = 1−home), E = 0.06.

No-reference favourite–longshot tests on all six series pooled:
- **V5:** buy the World favourite, the side with the higher (cheaper-route) ask, when its c is in [0.80, 0.97].
- **V6:** buy the longshot side when its c ≤ 0.20.

## Split
Chronological, per series. Design = games starting before that series' median start time among games with a valid T-5 quote. Later = the rest. Results are pooled across series within each half.

## Pass criteria (per variant)
- Design: n ≥ 100, mean > 0 at base cost, and mean > 0 at +1¢ stress.
- Later at +1¢ stress: mean > 0, t > 2.4, and one-sided sign-flip p ≤ 0.0083 (20,000 random sign flips of per-bet profits).
- A variant passes only if all of the above hold.

## Descriptive only (no pass/fail)
- Calibration tables: World T-5 mid (YES mid of each side) bucketed by 0.1, against the win rate, per series group (college basketball, college football, tennis, UFC/boxing). Also DraftKings close no-vig calibration.
- Mean |World mid − DraftKings fair| at T-5 for college.
- World drift: mid at T−6h vs T−5min, against the DraftKings open→close move (does World follow DraftKings?).
- Structural futures check (`structural.mjs`, live snapshot): conference-YES + champion-NO pairs, and YES/NO basket sums.

Any change after seeing results will be labelled post-hoc in RESULTS.md and treated as weaker evidence.
