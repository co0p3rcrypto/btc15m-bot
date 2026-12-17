# Frozen paper comparison

Begin Dec 17 2026 at 03:45 UTC. Compare the unchanged strict five-second benchmark with a single challenger for 13 full weeks. At second 300 use the frozen crossing signal. At second 305 require an eligible quote at least four raw cents cheaper than the decision ask. At second 315 make one simulated attempt at that same ceiling. No retry. Score actual displayed ask with the existing cost model, and separately charge the full ceiling. No live endpoint, signing or order submission.

Require positive full-ceiling P&L, no cash blocks, positive net excluding five best trades, at least 60 challenger trades, and paired one-sided weekly sign-flip p <= .05 against strict for further investigation. No interim threshold changes. Genuine DFlow execution still needs separate validation.

Run from repository root with Node 24 using `node research/ideas/renewal/forward.mjs`. The script caches complete windows under ignored research/data and replays all cached windows chronologically. Pending settlement stops collection without skipping a market. Run manually. No process is scheduled. Incomplete weeks are reported only as cumulative totals. After 13 weeks rerun for the final test.
