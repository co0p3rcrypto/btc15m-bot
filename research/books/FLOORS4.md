# Pre-registration X3 • hour-end floor in ETH, SOL, XRP and HYPE • 17 December 2026

Frozen before reading any alt-coin book for minutes 55–60. This extends pre-registration 24's BTC hour-end floor (60m + final 5m, passed) with the X2 rules unchanged:
* every hour from 1 Aug 00:00 to 14 Dec 08:00 UTC;
* the WX{coin}60M book and the WX{coin}5M window starting at hour + 55 min, at 1 s;
* scan 5m seconds 10–280;
* pair cost Σ[(ask + 0.5¢)/0.97 + 1¢] with depth ≥ $1 per leg;
* valid pairing from public strikes (YES at the lower strike, NO at the higher);
* first second under $1, repriced at +5 s and +10 s.

Report per coin and pooled: same close, double losses, events, profit, since 1 Oct, last event.

Pass, pooled, for a live read-only watcher only: ≥ 10 events at +5 s since 1 Oct, zero double losses, and positive profit at +10 s.

## Result (17 Dec 2026) — PASS (pooled)

| coin | events | fills +5 s | since 1 Oct | profit +5 s | profit +10 s | double losses | last +5 s fill |
|---|---|---|---|---|---|---|---|
| ETH | 51 | 21 | 14 | +$2.67 | +$2.31 | 0 | 11 Nov |
| XRP | 35 | 19 | 9 | +$2.49 | +$3.79 | 0 | 9 Nov |
| SOL | 27 | 9 | 2 | +$1.46 | +$0.29 | 0 | 2 Nov |
| HYPE | 12 | 9 | 1 | +$4.73 | +$4.60 | 0 | 4 Nov |
| **pooled** | 125 | 58 | **26** | **+$11.36** | **+$11.00** | **0** | |

All 3248 hours per coin were fetched (0 missing). Pooled rule (≥ 10 since 1 Oct, 0 double losses, +10 s profit > 0) passes. 13 fills fell in hours where the 60m and 5m closes differed (mostly the 7–13 Aug feed mismatch); each still paid $1 under the real results. No +5 s fill since 11 Nov, though ETH shows an unfilled-at-5 s event as late as 16 Dec. Profit is at 1 share per leg; it is a payout floor, not a prediction, and two-leg execution is not atomic.
