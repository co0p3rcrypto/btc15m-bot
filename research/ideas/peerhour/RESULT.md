# Peer-hour result (both families pre-specified in PROTOCOL.md)

Family 1 (four-asset peer moves, 48 trials): failed on coverage. Only 396 synchronized panels; no rule filled more than once in the nine design weeks.

Family 2 (single-book ETH/SOL/XRP, 32 trials), `node research/ideas/peerhour/singlecache.mjs && node research/ideas/peerhour/run.mjs --single`:
9,576 eligible panels, **0 design passes**. The rules with a positive worst-case stress mean had too few fills, or turned negative once the five best trades were dropped:
- 0.04/cross/fade: 18 fills, worst mean +$0.65/wk, minus best five −$0.29
- 0.10/cross/fade: 16 fills, minus best five −$0.54
- 0.10/away/fade: 8 fills (below 15)
- 0.10/compress/follow: 5 fills (below 15)

Nothing goes forward. The holdout weeks were not looked at.
