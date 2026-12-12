# Spotter — BTC 15m Quant Terminal

24/7 Node.js cloud runner + web terminal for 15-minute BTC directional prediction (`3m-Hyper` only, `< 5m left` cutoff, Coinbase live + Kraken mid + Kalshi `KXBTC15M` strike/settlement).

## Railway Setup

1. Upload the root files (`bot.mjs`, `index.html`, `package.json`, `quant-core.cjs`, `seed_log.json`) to your GitHub repo.
2. Start command: `npm start` · Health check: `/health`
3. Set `BOT_API_TOKEN` in Railway **Variables** (any random secret string).
4. Open `https://<your-railway-url>/#token=YOUR_BOT_API_TOKEN` once in your browser to pair the UI.
