# Pre-registration X2 • hourly payout floor in ETH, SOL, XRP and HYPE • 16 December 2026

Frozen before reading any ETH/SOL/XRP/HYPE 60-minute or 15-minute order book. It extends the only structural BTC finding (protocol 9 item 1, `floor-events.mjs`): 3816 of 3816 BTC pairs closed on the same price, with 18 hours under $1 after costs at a 5 s delay.

## Idea

The 60-minute market and the final 15-minute market of the same hour settle on the same closing price. Buying YES at the lower strike and NO at the higher strike pays at least $1. Thin coins have wide, separately quoted books, so the pair may be offered below $1 more often than in BTC.

## Rules

* **Series and hours:**
  * WX{ETH,SOL,XRP,HYPE}60M and the WX{coin}15M window starting at hour + 45 min;
  * every hour from 1 Aug 2026 00:00 to 14 Dec 2026 08:00 UTC;
  * a 1 s book from 15-minute second 30 to 599 in both markets.
* **Pair cost:** a second qualifies when both books are fresh at that second, not crossed, with depth ≥ $1 on the legs used. Pair cost = Σ over legs of [(ask + 0.5¢)/0.97 + 1¢].
* **Valid pairing:**
  * Known at decision time from the two markets' open prices, which are public once each market opens: YES on the lower-strike market and NO on the higher one. Equal strikes are excluded.
  * The candidate is the first second where the valid pairing costs < $1.
  * To save requests, market metadata is fetched only for hours where either pairing has such a second. This gives the same candidates.
* *Amended before any X2 book was read:* the first version picked the first sub-$1 second of either pairing and discarded it if invalid, which would wrongly skip later valid seconds.
* **Fill:** both legs repriced 5 s later (and 10 s as stress). The trade is taken only if the pair still costs < $1 then. No assumption of atomic execution.
* **Settlement check:** report how often the two close prices match and any double losses, per coin.
* **Report per coin and pooled:** hours scanned, valid events, events still under $1 at +5 s, profit at $1 per leg, last event date, and losses.
* **Pass (to justify a live read-only watcher for these coins, not trading):**
  * ≥ 10 valid events at +5 s since 1 Oct 2026;
  * zero double losses;
  * total profit > 0 at +10 s.

## Result (scored 16 Dec)

Valid-pairing events, and those still under $1 after the 5 s repricing, at $1 per leg:

| Coin | Hours | Same close | Double losses | Events | At +5 s | Profit +5 s | Profit +10 s | At +5 s since 1 Oct | Last event |
|---|---|---|---|---|---|---|---|---|---|
| ETH | 3248 | 2253/2253 | 0 | 23 | 9 | $0.17 | $0.11 | 6 | 8 Nov |
| SOL | 3248 | 2257/2257 | 0 | 30 | 13 | $0.38 | $0.16 | 5 | 29 Nov |
| XRP | 3248 | 2165/2165 | 0 | 14 | 5 | $1.22 | $1.19 | 1 | 2 Nov |
| HYPE | 3248 | 1850/1850 | 0 | 19 | 11 | $2.41 | $2.49 | 3 | 4 Nov |
| Pooled | 12992 | 8525/8525 | 0 | 86 | 38 | $4.18 | $3.95 | 15 | 29 Nov |

* **Pooled:** passes. 15 events at +5 s since 1 Oct (≥ 10 required), zero double losses, and positive profit at +10 s. No single coin passes on its own.
* **What this licenses:** a live read-only watcher for these coins, not trading. Together with BTC (18 events at +5 s, $2.27), the floor is the project's only structural, prediction-free finding. It pays roughly $0.35 a week at $1 per leg and has become rarer since early November.
* **Process note:** the first XRP and HYPE run was overwritten in `floors2.json` by the parallel ETH and SOL run, writing the same file. Their summaries above come from the run log. The script now merges per coin, and they were rerun from cached books.
