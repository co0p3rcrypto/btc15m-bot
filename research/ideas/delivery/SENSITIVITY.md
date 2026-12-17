# Quote timestamp sensitivity

The public API and historical book can show different prices around the same second. The ongoing delivery diagnostic suggested that comparing one second later might reduce the discrepancy. Before calculating any shifted return, measure the following as a falsification exercise. There is no strategy selection. These are the same 26 weeks used in research.

Repeat the existing frozen, additional ETH and premium, and seven-minute portfolios with all World observations shifted by a constant zero, one or two seconds. Leave external signals fixed at their original timestamps. Keep the original decision sequence, confirmation and execution intervals. Decisions cannot see any observation before its actual second completes. Also evaluate execution five seconds later, full limit, +1¢ additional cost and a five-second delay including prior-week-only small-purchase premiums at median and 90th percentile. Keep the same reserve, cash, daily loss cap, exclusions, and no-retry terms. Record overlap in attempts and fills by contract and side relative to zero shift. Reconcile the unshifted case against all published trades before accepting the audit. This is sensitivity to synchronization, not an empirical fill distribution or a new traded signal.

## Result

All three unshifted accounts and all 26 weekly results in each scenario reconciled with the previous replay. An independent check directly read 395 compressed World book files and reproduced all nine base accounts week by week, including quote times and the side of each trade. The longest rule set had the following results on the reused June–December history. Currency is simulated CASH.

| Shift | Fills | Same contract and side as original | Win count | Weekly | Wait +5s | Limit | Cost +1¢ | Drawdown | Losing weeks | Idle | ≥$6 weeks |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 s | 160 | 160 | 113 | 2.962 | 2.334 | 2.069 | 2.753 | 3.203 | 4 | 2 | 5 |
| 1 s | 144 | 87 | 86 | 1.277 | 0.704 | 0.666 | 1.127 | 5.967 | 8 | 1 | 0 |
| 2 s | 159 | 66 | 90 | 0.920 | 0.674 | 0.336 | 0.766 | 7.948 | 7 | 2 | 1 |

Of 218 original intents, 126 and 93 survived on the same side at +1 and +2 seconds respectively. Re-running the full selection criteria changes which markets qualify. This has a much larger effect than changing fill latency alone. Over the final 22 weeks, strict limit checks with an additional five-second execution wait and a rolling small-buy premium reduced the 0, 1 and 2 second scenarios to 1.555, 0.302 and 0.349 weekly (median premium) or 0.681, 0.180 and −0.087 (90th percentile with a five-second lookback). These cost stresses use different observation alignments as specified in [the prior work](../printstudy/README.md). They do not estimate a live fill rate. The original clock is an unusually favorable historical alignment. Leave paper trading unchanged and test new hypotheses across multiple timings without optimizing the shift.

Run `node research/ideas/delivery/sensitivity.mjs`, `node research/ideas/delivery/check.mjs` and `node --test research/ideas/delivery/*.test.mjs` from the root with the printstudy cache and original archives.
