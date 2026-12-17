# HIP-4 consistency arbitrage: dead (artifact)

Idea: buy YES above the lower strike plus NO above the higher strike, same asset and expiry. That pays at least $1 in every outcome
(apart from settlement-source divergence across venues), so a combined ask below $1 − fees is free money.

Data: recorded books ws1–ws3 (about 20.6 h, 17–18 Dec 2026). Run from research/ideas/hip4.

- **Same venue and source** (`node ../hip4arb/scan.mjs data/ws*.jsonl`): 1 hit, not tradable. The ladders are internally consistent.
- **Across venues** (fox Chainlink 60s against out perp mark, BTC 15m): the first pass found 46 tradable "hits" and +$66.
  All were an artifact. Hyperliquid sends every outcome l2Book as one batch roughly every 18.4 s.
  The scan priced each pair after the first leg had updated but before the second leg's message in the same batch arrived.
  Each "hit" paired a fresh leg with an 18 s-old one, and none survived 1 s.
- **`replay.mjs`** applies each batch in full before pricing (`BANK=1000 node ../hip4arb/replay.mjs`): **0 opportunities**.

Side finding for the H4 evaluation: outcome books are sampled about every 18 s in our recordings.
H4 prices each book against Deribit or the settlement model, never one outcome book against another, so the artifact does not apply to it.
