# Spotter

BTC 15-minute research terminal for World.xyz WXBTC15M markets. It runs 24/7 on Railway, collects quote-only DFlow shadow observations and **does not trade** (`WORLD_AUTO_TRADE=false`).

## Deploy on Railway

1. Push this folder to a GitHub repository (repository root = this folder).
2. Railway → New Project → Deploy from GitHub repo. Node 24 is selected from `.nvmrc` and `package.json`; `railway.json` sets `npm start` and the `/health` check.
3. Add a **Volume** mounted at `/data`. The SQLite ledger and shadow database live there; without it they are lost on redeploy.
4. Copy the variables from `.env.example` into Railway → Variables. Set `BOT_API_TOKEN`, `DFLOW_API_KEY` and `SOLANA_RPC_URL` as secrets.
5. Open the generated domain. Enter `BOT_API_TOKEN` once (stored only in that browser), or open `https://<domain>/?token=<token>` once.

The 5B collector (`WORLD_SHADOW_5B=true`) quotes both sides at Turbo minutes 2, 3, 4 and 6 (quote-only, needs `DFLOW_API_KEY`) and stores them in `/data/world-shadow-5b.sqlite`. `ENTRY_TIMING` defaults to `turbo`; changing it forces a model retrain.

Pages: `/` dashboard · `/legacy` previous full terminal · `/health` health check. API endpoints require the token (`x-bot-token` header or `Authorization: Bearer`).

## Safety

Keep `WORLD_AUTO_TRADE=false`. Grade A alerts do not authorize orders. The two research engines operate independently of signing and order submission.

## Proposal 6 v1 · event-driven dry run

Run `node --test p6.test.mjs` for a deterministic synthetic replay without credentials or external requests. The btc15m-bot-production.up.railway.app service defaults to collection when WORLD_SHADOW_6 is unset. Set WORLD_SHADOW_6=false to disable it. Other installations default off. For explicit prospective collection set `WORLD_SHADOW_6=true`, `WORLD_ENABLED=true`, `WORLD_AUTO_TRADE=false`, and `ENTRY_TIMING=turbo`. Use persistent DATA_DIR and a DFlow key. Enable 5B alongside for comparison. P6 uses a separate world-shadow-6.sqlite and the authenticated GET /api/world/shadow6 endpoint. No wallet is needed. A single process should own the data directory.

The first full contract after initialization starts the comparison. Sample Coinbase and Kraken every second, using local receipt times. Share World books with 5B when enabled, otherwise poll every five seconds. The book has a 15s receipt-age ceiling. Missing upstream event timestamps limit lag inference. An opportunity requires both fresh exchanges on the same side of the World strike and moving that way over 60s, non-rising same-side midpoint, aligned one-minute taker flow, a bias-qualified Turbo Grade A prediction with regime and volatility checks, and at least three points above the ask. There is no fixed minute list. The model remains calibrated on historical checkpoints. Its probabilities at other times are unvalidated.

Require eight seconds of persistence, then request a $1 quote without a wallet. Recheck signal, contract, five-minute cutoff, 70¢ cap, minimum shares and three-point edge after receipt. Throttle requests to one per 30 seconds. Reject gaps, expired responses, signal changes and transaction-bearing responses. At most one paper entry per window. Store rejected requests and the first verified World finality. No key means no usable quotes.

Both comparison accounts start at $23.50. Each paper entry uses minimum shares and assumes an additional $0.01 fee, with $1.01 reserved until observed finality. This is a sensitivity assumption, not a verified fee. At a $5 UTC gross limit four full losses leave too little for another entry. The 5B comparison uses the same fee model here, independently of the frozen original 5B report. No fill or submission failures can be inferred from quote data.

The API includes running seven-day buckets (last bucket partial), drawdown, reservations, attempt status counts, and the most recent 96 windows of sampling coverage. Missing windows, sparse books, disabled collectors and unresolved labels make comparisons inconclusive. Only compare complete common periods after checking both logs. Exclude no losing or zero-trade weeks. The comparison changes timing AND filters. A separate control applying these same filters only at checkpoint times would be needed to isolate timing. Do not tune on prospective results or claim profitability from the dashboard.

## Tests

```sh
npm install
npm run check
npm test                                   # app tests

```

## Research

The research files (shipped separately in Spotter-research.zip) hold the offline replays, the independent audit (`audit/AUDIT.md`) and Proposal 5B (`p5b/`). All historical results are chart-price proxies, not executable quotes or fills. The $6/week target has not been validated.

## 6.1 World paper accounts and historical comparison

Production defaults to both 5B and 6 when the corresponding Railway flags are absent. Explicit false overrides either one. 6.1 runs inside 6, using the same SQLite file with separate tables. Both collectors require dry-run mode. The authenticated dashboard exposes the chart replay at /api/research/61 and current lab accounts via /api/world/shadow6. Keep a persistent volume. 5A still requires independent agreement between the displayed and metadata strike.

The lab records a signal after eight seconds of sampled agreement, on each new qualifying episode or price/edge eligibility transition. It records the World bid, ask, strike, side, timing and decision inputs. Shorter episodes and missing inputs do not count as signals. The first eligible signal per strategy and contract is considered. Rejected signals receive the same identity-checked World finality as accepted ones. Outcomes, costs, UTC reservations and daily gross losses are replayed separately for each paper account. Unresolved entries stay reserved. W/L means correct/incorrect settled directions. Estimated entry cost per share is (ask + $0.005) / 0.97 with another $0.01 charged per $1 trade. For prices above 70 cents, the entry is rejected. No order is placed.

To regenerate backtest61.json with Node 24 and Python 3, run from the repository root:

    python3 research/flow.py
    node research/replay61.mjs /path/to/Spotter-T3/research
    node --test p61.test.mjs

Supply the original private frozen research folder (audit/rows.mjs and dependencies, world-inputs.json, world-13w.json, quant-core.cjs and world-calls.csv). These inputs stay outside deployment. The download uses [Binance public spot klines](https://github.com/binance/binance-public-data) with verified SHA-256 archives. Signed BTC volume is twice taker buys less total volume in the minute ending at the checkpoint. Combined uses the Binance open-to-close direction alongside Coinbase as an approximation. It cannot reconstruct Kraken, Coinbase taker flow, continuous holds, route rejection or fills. Chart estimates use (midpoint + $0.01) / 0.97 plus a $0.01 fee. Stress increases the premium to $0.02 and reruns affordability and funding. The four legacy controls retain their original reference checkpoints. All nine simulations share the frozen regime adjustment stream. The 5A probabilities are from the earlier settled-only forecast export.

Weekly results use entry time in seven-day intervals from September 14 at 08:30 UTC. Account balance drawdown uses settlement order. Signal counts, wins and returns are not additive across strategies. Intervals use Student t on 13 weekly observations, with no adjustment for overlapping research or serial dependence. This is exploratory research on previously used data.
