# Pre-registration 25 • floors in a new market's opening seconds • 17 December 2026

Frozen before scanning these seconds. Pre-registration 24 found 13 of 27 BTC hour-end floor fills at the first scanned second (5m second 10), when the new market opens out of line with the older one. All earlier scans skipped each new market's opening seconds:
* pre-registration 9 and X2 started at 15m second 30;
* pre-registration 24 started at 5m second 10.

## Rules

Floor rules are unchanged from X2 and 24:
* valid pairing from the public strikes (the new market's strike is the 60 s mean before its open, known at second 0);
* pair cost Σ[(ask + 0.5¢)/0.97 + 1¢] with depth ≥ $1 per leg;
* the first second under $1, repriced at +5 s and +10 s.

Only the opening seconds are scanned:
1. BTC60M + final BTC15M: 15m seconds 1–29.
2. BTC60M + final BTC5M: 5m seconds 1–9.
3. BTC15M + its final BTC5M: 5m seconds 1–9.

An event is counted only if the same hour or quarter had no event in the already-scored later seconds (no double counting). Report per pair as before.

Pass per pair, for adding those seconds to the live watcher only: ≥ 10 events at +5 s since 1 Oct, zero double losses, and positive profit at +10 s.
