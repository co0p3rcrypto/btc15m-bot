# Spotter · World.xyz shadow evaluation

Use this folder as the Railway project root with Node 24 and the existing ws dependency. Run `node --test *.test.mjs` for the local tests. The start command is `npm start`.

## Railway variables

```dotenv
WORLD_ENABLED=true
WORLD_AUTO_TRADE=false
WORLD_SHADOW_5A=true
DFLOW_API_URL=https://quote-api.dflow.net
MAX_SHARE_CENTS=70
MIN_REM_MINS=5
WORLD_MAX_DAILY_LOSS_USD=5
DATA_DIR=/data
```

Mount the persistent volume at the configured data directory. Set BOT_API_TOKEN and DFLOW_API_KEY through Railway variables. Provide a working Solana RPC endpoint through SOLANA_RPC_URL for mint validation. The collector uses a quote-only GET /order on quote-api.dflow.net with the API key, without a wallet or transaction. It runs only in World dry-run mode. The flag defaults to off. A missing key displays a waiting state.

## Reading the results

The World card shows training progress, the last eligible snapshot and forward results. GET /api/world/shadow accepts the existing bot authentication headers. It returns status and up to 500 recent attempts with associated decisions. Pass the returned before value as ?before=... for the preceding page until it is null. The separate world-shadow-5a.sqlite file stores observations and outcomes.

The collector reads the individual WXBTC15M contract every ten seconds while monitoring, checking UTC start and close, CASH accounts and strike. It evaluates Spotter's configured Grade A profile with the World strike, starting at minute two, including the signal hold and bias rules. It samples the chosen side at $1 with at least five minutes left. The first quote passing the worst-case cap is recorded once per window. A subsequent attempt after an unavailable or overpriced quote requires a qualifying signal and at least 30 seconds. Finalized World results with matching identities and binary redemption values supply the label.

The model starts with the World midpoint and learns a ridge-regularized correction to its log odds. Inputs include Spotter's probability minus DFlow cost, quote premium, spread, volume and open interest as liquidity proxies, direction, regime, time left, strike distance and BTC versus probability changes around 30, 60 and 120 seconds. Missing movement history has explicit indicators. The latest 500 earlier finalized windows form the training pool. Predictions start after 100 outcomes with at least 20 wins and 20 losses. These are initial research settings.

Lower Brier scores mean better probability forecasts. All three scores use the same forward observations. The comparison replays all qualifying entries and two 3-percentage-point edge filters, one using Spotter and one using 5A. Each simulation starts at $23.50, reserves $1 until the outcome is observed and caps UTC gross losses plus reservations at $5 or the lower configured limit. Returns assume minimum quoted shares and a $1 winning payout per share. Network costs, failed transactions and fill delays require execution data. Weekly results group settled entries by their Monday UTC entry week. Partial weeks and weeks with no settled entries need to be accounted for when comparing with a $6 target.

[World market example](https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/WXBTC15M-26DEC140915-15) · [DFlow order reference](https://pond.dflow.net/resources/trading-api/order/order)
