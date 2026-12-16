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

## Result (17 Dec 2026) — not passed (sample too small); a live lead
* 11 cross-dex pairs met the volume and price filters. Only 9 pair-weeks qualified (trailing carry ≥ 20%/yr with ≥ 3 weeks of shared history), from 28 Sep.
* Mean net **+0.76% per pair-week** after 0.28% costs. Week-clustered t = 1.89; first half +0.95%, second half +0.61%. 22% of pair-weeks had negative realised carry.
* Trailing carry averaged 74%/yr; the realised carry the following week averaged 54%/yr, so most of it persisted.
* UNITREE (para short / xyz long) supplies 8 of the 9 pair-weeks: +0.87%/week net.
* The largest current gaps (NVDA, MU, SNDK, io vs xyz) are on dexes too new for the rule's 3-week history.
* **Fails the ≥ 20 pair-weeks and t > 2.4 bars.** Re-run unchanged (`node research/ideas/hip3/carry.mjs`) after mid-January 2027, when the newer listings have history. Basis risk between dexes, per-dex fees and liquidation margin still need checking before any money is used.
