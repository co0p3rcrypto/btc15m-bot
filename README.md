# BTC 15m Cloud Bot + Telegram Alerts

24/7 headless Node.js runner extracted directly from `btc_15m_predictor_22.html` (`#quant-core-src`). It streams live BTC data, locks Kalshi `KXBTC15M` Price-to-Beat (`floor_strike`), arms `UP (A)` / `DOWN (A)` calls, sends instant Telegram pings, settles every 15-minute window, learns from wins and losses, and serves an `/export` JSON file compatible with your browser UI's **More → Import** button.

## 1. Create Your Telegram Bot (2 minutes)

1. Open Telegram and message **@BotFather**.
2. Send `/newbot`, pick a name and username, and copy the **HTTP API token** (`TELEGRAM_BOT_TOKEN`).
3. Open a chat with your new bot and press **Start** (or send `hi`).
4. Message **@userinfobot** (or visit `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates` after messaging your bot) to get your numeric `Id` (`TELEGRAM_CHAT_ID`).

## 2. Run Locally or on a Cloud Host

### Option A: Railway / Render / Fly.io (No terminal server management)
1. Upload this folder to a private GitHub repo (or deploy via CLI).
2. Set environment variables from `.env.example` (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ENTRY_TIMING=hyper`, `DATA_DIR=/data`).
3. Attach a persistent volume at `/data` so `state.json` and `journal.json` survive redeploys.
4. Start command: `npm start` (runs `node bot.mjs`).

### Option B: Any VPS (Oracle Cloud Free Tier, DigitalOcean, Hetzner)
```bash
npm install
cp .env.example .env
# Edit .env with your TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID
npm start
```
To keep it running forever with `pm2`:
```bash
npm install -g pm2
pm2 start bot.mjs --name btc15m-bot
pm2 save && pm2 startup
```

## 3. Telegram Commands & UI Sync

- **`/status`**: Live BTC price, Kalshi PTB, window countdown, active armed call (or block reason), and `XW-YL` record.
- **`/stats`**: Win rate, last 5 settled calls, and regime breakdown.
- **`/train`**: Triggers a fresh walk-forward Deep-Train + journal replay immediately.
- **Sync back to your browser (`btc_15m_predictor_22.html`)**: Open `http://<your-host>:3000/export` in your browser to download `btc15m_call_log.json`, then click **More → Import** in `btc_15m_predictor_22.html`.
