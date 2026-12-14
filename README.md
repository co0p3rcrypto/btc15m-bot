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

Keep `WORLD_AUTO_TRADE=false`. The live executor currently trades every Grade A call under the 70¢ cap with no edge or lag filter, which lost money in every backtest (see `research/audit/AUDIT.md`, defect D1). Do not enable it until that is fixed and validated on executable quotes.

## Tests

```sh
npm install
npm run check
npm test                                   # app tests

```

## Research

The research files (shipped separately in Spotter-research.zip) hold the offline replays, the independent audit (`audit/AUDIT.md`) and Proposal 5B (`p5b/`). All historical results are chart-price proxies, not executable quotes or fills. The $6/week target has not been validated.
