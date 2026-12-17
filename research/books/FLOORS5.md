# Pre-registration X4 • alt-coin quarter floor (15m + final 5m) • 18 December 2026

Frozen before reading any alt-coin 15-minute book for seconds 600–899. Pre-registration 24 tested this pairing for BTC only, where it failed on frequency (9 fills at +5 s). Alt-coin books are quoted further out of line with each other: the alt hour-end floor (X3) passed with 58 fills against BTC's 27.

## Rules (X3 rules unchanged; only the pair changes)

* **Data:**
  * WX{ETH,SOL,XRP,HYPE}15M window starting at hour + 45 min, 1 s book for 15m seconds 600–899 (newly fetched, cached under `WX{coin}15M-end/`);
  * WX{coin}5M window starting at hour + 55 min (already cached);
  * every hour from 1 Aug 2026 00:00 to 14 Dec 2026 08:00 UTC.
* **Scan:** 5m seconds 10–280.
* **Pair cost:** Σ[(ask + 0.5¢)/0.97 + 1¢] with depth ≥ $1 per leg.
* **Valid pairing:** from the public strikes, YES at the lower strike and NO at the higher. Equal strikes are skipped.
* **Entry:** the first second under $1, repriced at +5 s and +10 s.
* **Pay:** from the real World results of both markets.

Report per coin and pooled:
* same close and double losses;
* events and fills at +5 s;
* profit at +5 s and +10 s;
* fills since 1 Oct and the last fill;
* overlap with X3 fills in the same hour, since both use the same 5m market.

**Pass, pooled, for a live read-only watcher only:** ≥ 10 fills at +5 s since 1 Oct, zero double losses, and positive profit at +10 s.

This covers the hour's final quarter only, the one where 5m books are cached. The other three quarters are fetched only if this passes, and would be a separate test.

## Result (18 Dec 2026): FAIL

| coin | events | fills at +5 s | since 1 Oct | profit at +5 s | profit at +10 s | double losses | last +5 s fill |
|---|---|---|---|---|---|---|---|
| ETH | 9 | 2 | 0 | +$0.43 | +$0.02 | 0 | 8 Aug |
| SOL | 15 | 1 | 0 | +$0.03 | +$0.03 | 0 | 9 Aug |
| XRP | 18 | 0 | 0 | $0.00 | $0.00 | 0 | none |
| HYPE | 10 | 2 | 0 | +$1.08 | $0.00 | 0 | 9 Aug |
| **pooled** | 52 | 5 | **0** | +$1.54 | +$0.06 | 0 | |

All 3,248 hours per coin were fetched, with 0 missing. The pass rule needs at least 10 fills at +5 s since 1 Oct, and there are 0.

The quarter pair is priced consistently in the alt coins too. The other three quarters will not be fetched, as pre-registered.
