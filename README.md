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
