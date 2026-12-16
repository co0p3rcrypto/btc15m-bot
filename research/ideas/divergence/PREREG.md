# PREREG — World vs Polymarket divergence (historical, settled markets)

Written 2026-12-17, before any World-price vs outcome calculation. Until this point I had looked only at:
event inventory, the matching of outcomes, data availability, and whether World and Polymarket resolved
the same way (that last check uses no prices).

## Universe (fixed before looking at edges)
- World events that are finalized (or finalized outcomes of a partly settled event, MLS Cup) in long-dated
  series, with a resolved Polymarket counterpart: 33 events / 622 matched outcomes. The list is in
  `pairs.json`; the outcome matches are in `research/data/divergence/matches.json` (`match.mjs`).
- Excluded before testing: Fury-Joshua (Polymarket has one two-sided market, World opened ~10 days out),
  US Open / Next Gen ATP (no Polymarket winner market for 2026), McConnell and Musk net worth (Polymarket
  asks a different question), WSOP poker (no counterpart). Game-by-game series are out of scope (not long-dated).

## Data
- World: `/market/{t}/price-history`, 1 h resolution, YES and NO books (`ask`, `askQty`).
- Polymarket: `data-api.polymarket.com/v2/prices-history?token_id=<YES>&bucket_seconds=21600` (6 h buckets;
  the old clob endpoint returns 410). Changed from 1 h before any outcome analysis: 1 h buckets come back empty
  for markets older than a few months. Checked on a market that has both: the 6 h value at T equals the 1 h
  value at T (a point sample at T, not a later close). Points with `resolution_seconds == 0` are dropped: they are the
  appended resolved/current value, not a historical price.

## Panel
- Snapshot times: every 6 h on the UTC grid (00, 06, 12, 18).
- Window: from World `openTime` to `T_end − 24 h`, where `T_end = min(World closedAt, Polymarket market
  closedTime)`. The last 24 h are excluded because quotes there may be stale against a known result and
  may not be fillable.
- World quote at t: last World point with ts ≤ t and ts > t − 6 h. Use the ask of each side, only if
  0 < ask < 1 and askQty > 0.
- Polymarket price p at t: last point with timestamp ≤ t and timestamp > t − 6 h. Must satisfy 0.01 ≤ p ≤ 0.99.
- Polymarket market volume ≥ $10,000 (the alert's MIN_POLY_VOLUME; final volume, a mild look-ahead
  that only filters thin markets).

## Signal and bet (copied from world-diverge.mjs)
- cost(a) = (a + 0.005)/0.97 + 0.01 per World share.
- edge_yes = p − cost(yesAsk); edge_no = (1 − p) − cost(noAsk). Take the larger side.
- Signal at threshold X when X ≤ edge ≤ 0.40 (gaps above 0.40 are treated as a different question, as in the alert).
- One bet per World outcome: the FIRST snapshot that signals; side and ask from that snapshot. No re-entry.
- Profit per share = 1[World result == side] − cost(ask).

## Variants (at most 3, Bonferroni)
- X = 0.08 (primary), 0.04, 0.12. Bonferroni one-sided α = 0.05/3 → required t ≥ 2.39.

## Statistics
- Report n bets, number of distinct events, total profit, mean, win rate, naive t (bets i.i.d.)
  and event-clustered t (sum of profit per event, t-test across events). The clustered t is the one that counts:
  outcomes in one event are not independent.
- Chronological split by World event close: EARLY = closedAt < 2026-10-01 UTC; LATE = on/after.
- Descriptive only (not a test): same rule restricted to series in the alert's DIVERGE_SERIES; and a stress
  case with +0.02 extra cost per share.

## Pass criteria (primary X = 0.08)
All of:
1. n ≥ 20 bets across ≥ 5 events;
2. total profit > 0 and event-clustered one-sided t ≥ 2.39;
3. mean profit > 0 in both EARLY and LATE.
Otherwise: FAIL. 0.04 and 0.12 are reported with the same criteria; passing only at one of them is a weak
signal, not a pass.

## Resolution mismatch
For every matched pair, compare World `result` with Polymarket's resolved outcomePrices. Report the rate.

Any change to this rule after seeing results will be listed under "Deviations" in RESULTS.md and treated as
a new, weaker test.
