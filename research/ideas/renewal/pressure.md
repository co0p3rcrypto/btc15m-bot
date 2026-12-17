# Spot and perpetual pressure

Standalone paper study. Compute signed taker imbalance as twice buyer volume over total minus one on the last one or five completed minutes at minute five. Require opposite signs with magnitude >= 20% on both venues or consensus with both >= 20% in the same direction. Follow or fade spot. Separate markets by whether BTC moved with or against spot pressure over the same interval. Sixteen rules.

Check direction in 2021–23 and 2024 through May 2026 using BTCUSDT close at minute 15 versus the pre-open close. Measure incremental direction when both signals are near the strike (five-minute move within two basis points). No synthetic payouts. Require >=100 observations and >50% in both spot periods for directional support. On 26 reused World weeks use second 300, midpoint 40–60%, spread <=4 cents. No condition on spot distance for World. Require positive halves, extra cent, 10-second fill and profit excluding top five wins, >=30 trades, no funding blocks and directional support. No change to frozen BTC.

Follow-up after screening. The one-minute opposing-flow, price-against-spot candidate follows the price move. Test limiting entries to the decision ask or one or two cents lower. Separately exclude spreads widening by arrival. Enforce extra cost within the ceiling. Keep all original gates. Report a paired account replay with the frozen strategy on the common 26 weeks, giving it priority whenever the BTC signal qualifies before observing second 315. Avoid overlapping orders. Exploratory only.

## Results and limits

Freeze for further paper observation only. At minute five require absolute one-minute signed imbalance of at least 20% in both spot and perpetual, with opposite signs. BTC spot price must have moved against spot imbalance. Follow the price move. At second 300 require World midpoint 40–60%, spread at most four points. At 305 require a non-increasing ask and traded-side spread. The nominal replay assumes immediate acceptance at that displayed quote. A separate delayed replay waits another five or ten seconds with the original ask ceiling.

One of six post-hoc filters passed, after 16 initial rules. Standalone 41 trades +0.444/week. In the shared account reserve all frozen signal markets before entry. 37 extra trades +11.879793 total, 95% unadjusted incremental weekly interval -0.073 to +0.986. First half +1.395, later +10.485. Combined +59.205648 over 26 weeks, three weeks at target. Additional five and ten second waits gave combined 2.302 and 2.192 weekly. Reused December checkpoint had one standalone winning fill. No prospective or DFlow validation. The earlier directional proxy uses a different near-strike condition and does not demonstrate profit.

Run pressure.py then pressure.mjs and pressure-book.mjs, then pressure-check.py and pressure-check.mjs from the repo root using the research/ideas/renewal/ prefix. Requires local archive caches and public Binance and World access for checkpoint.

## Additional audit

Early June and December 17 outside the main period were inspected in other studies. Run pressure-fresh.mjs to check the new pressure rule on those windows. No new pressure fills. December 14–16 remains separate. The 305 trigger uses the spread visible at that second. Assess executable timing separately with 310, 315, 320 displayed snapshots, each with four distinct price conditions in pressure-audit.mjs. Preserve the 310 decision ceiling as timing control.

Next test the five-minute accumulated imbalance as a fallback when spot and perp signs disagree, either with or against trend and each side. Require the same spread, price and additional five-second wait. Never reuse a market reserved by the frozen decision or original pressure signal. Report all four variants, both halves and contribution without the best week. This is a post-hoc study on reused markets.

The five-minute opposing-flow price-following fallback added 13 trades and 1.960682 CASH to the delayed control. The single extra fill outside the 26 weeks lost 1.01 in June. December 17 through 08:45 UTC yielded zero trades. The added periods have already been used for other rules. December 14–16 is excluded from this audit. Treat the improvement as unvalidated. Use pressure-audit.mjs, pressure-multi.mjs, pressure-fresh.mjs and pressure-fallback.mjs after the original scripts. The two period checks use public Binance and World history. The delayed columns use actual 310 snapshots. All strategies are paper only.
