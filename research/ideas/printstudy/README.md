# World trades and the cost of entry

## Decision on 17 December 2026

No new signal qualified. Leave the live app and all three paper rules unchanged. The figures below are simulated CASH after modeled costs, using $23.50 initial cash and fixed $1 tickets. All 26 weeks have been used for earlier research.

| Rule | Trades | Wins | Weekly mean | All legs 5 s later | Pay limit | Drawdown | Idle weeks | Losing weeks | Weeks ≥ $6 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Frozen paper rule | 106 | 77 | 2.378 | 2.037 | 1.656 | 3.030 | 2 | 2 | 4 |
| Plus ETH and futures premium | 136 | 98 | 2.736 | 2.257 | 1.919 | 3.030 | 2 | 3 | 3 |
| Plus the seven-minute rule | 160 | 113 | 2.962 | 2.334 | 2.069 | 3.203 | 2 | 4 | 5 |
| Plus the selected reversal | 172 | 123 | 3.257 | 2.576 | 2.325 | 3.507 | 2 | 4 | 6 |

The prior slow case moved only five-second arrivals to ten seconds. The delay here also moves ten-second arrivals to fifteen. Reserving every earlier triggered order before seeing its arrival produced the same seven-minute portfolio. The last row is a retrospective comparison.

## Print findings

Of 17,472 BTC markets, 13,537 had swaps by second 530. The four rule families produced 64 variants. No rule passed the initial 13-week criteria or any weekly refit. The highest historical mean came from fading recent signed flow at minute nine after a reversal with two cents of improvement. This rule added $7.671022 in 12 simulated trades with 17 inactive weeks. Only four trades came in the design half. A joint two-week sign flip gave p = 0.9818 for the largest net across all 64. The signs preserve rule dependence within a block. This check assumes symmetric independent blocks and excludes prior searches.

Testing the same reversal without adjustments produced 10 signals and no qualifying order in 657 additional BTC markets. No qualified order appeared in 12,768 SOL windows or 3,192 each on ETH, XRP and HYPE (only :45 starts on those three). Only 162 of the non-BTC books met a potential trigger before seeing the tape. Many windows lacked usable prices. No profitable transfer is demonstrated. A separate 32-rule check for unusual premiums vs prior weeks produced no walk-forward selections. See PROTOCOL.md for rule timing and price assumptions.

## What actual swaps can tell us

The first 600 seconds per market contain 14,522 buy swaps of $0.75 to $1.25. There were 7,133 paired with a valid eligible offer in the same second. Of those, 16.7% had cash per share at or below our modeled worst price. The median difference between the swap and displayed offer was +2.36 cents. At a five-second lookback the median was +1.88 cents, and coverage rose to 44.6% on 7,276 matches. No same-side small swap fell within five seconds of the planned arrivals on the seven-minute portfolio. There were only 565 purchases of exactly one dollar in the entire sample. Quote request time, actual route, slippage, fee tiers and execution failures are unavailable. These numbers describe other users' prints and cannot establish our own fills.

The following comparisons use only weeks 5–26 so that each price adjustment could be fitted to prior weeks. No adjustment to week 5 uses week 5 prints. The stress cases include an extra five seconds on all legs and reject any adjusted price that would breach the original effective ceiling. The median case uses the same-second offer and the tail case uses an offer five seconds before the observed trade with the 90th percentile premium. Both retain the 3% share haircut, a deliberately conservative assumption.

| Portfolio | Original weekly mean | Median stress | Tail stress |
|---|---:|---:|---:|
| Frozen | 2.734 | 1.417 | 0.686 |
| With ETH, premium and seven-minute rule | 3.334 | 1.555 | 0.681 |
| Also with selected reversal | 3.638 | 1.749 | 0.818 |

The last portfolio had $5.05 maximum drawdown and only one week reaching $6 under median stress. Drawdown can span several days. The $5 gross cap remained active each UTC day.

## Reproduction

Run from repository root with Node 24. Use the existing local World historical books, public swap caches, settlement tables, BTC series and prior pressure, ETH and basis vote caches. Raw data are ignored by Git. Run these files under research/ideas/printstudy in order with node.

1. cache.mjs creates the local synchronized book array and anonymous trade data. The array omits signer keys and never carries quotes forward.
2. benchmark.mjs rebuilds entries and checks earlier weekly totals. prints.mjs tests trade signals. execution.mjs measures historical gaps. costs.mjs tests premiums and price sensitivity.
3. transfer.mjs --btc and transfer.mjs --assets check other periods and series using the public history endpoints. Reuse cached responses.
4. verify.mjs compares 76,800 source seconds and 68 replays with the independent event ledger in ../hourbridge/ledger.mjs. Run node --test research/ideas/printstudy/*.test.mjs research/ideas/hourbridge/*.test.mjs.

The reports preserve weekly paths and failures. The historical t intervals are descriptive and ignore the large number of earlier searches. The diagnostics never use an account, wallet, signing key or order submission.
