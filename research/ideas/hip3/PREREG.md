# H1 — Cross-dex funding carry on Hyperliquid HIP-3 (pre-registered 17 Dec 2026, before any funding history is read)

The same underlying (e.g. NVDA) is listed on several Hyperliquid perp dexes (main, xyz, io, para, flx, ...), each with its own hourly funding. Short where funding is higher and long where it is lower, at equal notional. Price risk largely cancels (live snapshot: mark gap ≤ 0.1%), and the position earns the funding difference. The only thing seen so far is one live snapshot of current rates.

* **Universe:** every base asset listed on ≥ 2 dexes now, with both legs' 24 h notional volume ≥ $500k in the live snapshot. Pairs are formed between every two dexes listing the asset.
* **Data:** Hyperliquid public `fundingHistory` (hourly rates) for each listing, as far back as available, up to 90 days.
* **Rule (walk-forward, no look-ahead):**
  * Every Monday 00:00 UTC, for each pair, compute the trailing 7-day mean funding difference (short dex − long dex, oriented to be positive).
  * Enter every pair whose trailing carry ≥ 20%/yr.
  * Hold 7 days and earn the realised hourly difference over that week.
* **Costs:** entry plus exit taker on both legs = 4 × 0.07% = **0.28% of one leg's notional per week held**. This is conservative; HIP-3 fees vary by dex.
* **Ignored:** price basis risk between dexes (reported separately as the max mark gap).
* **Pass:**
  * ≥ 20 pair-weeks;
  * mean net carry per pair-week > 0 with t > 2.4 (clustered by week);
  * net positive in both halves of the history;
  * the share of pair-weeks where realised carry turned negative is reported.
