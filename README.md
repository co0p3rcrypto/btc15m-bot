# BTC 15m Cloud Bot + Telegram Alerts (v2)

A 24/7 headless Node.js runner built on the same model as `btc_15m_predictor_22.html`. `quant-core.cjs` is the page's `#quant-core-src`, copied verbatim. The bot:

- streams Coinbase BTC-USD plus the Kraken mid,
- locks the Kalshi `KXBTC15M` target (`floor_strike`) for each window,
- arms `UP` / `DOWN` calls with the page's exact grade and hold rules,
- pings Telegram,
- settles every 15-minute window, using Kalshi's own result when it is available,
- learns from wins and losses,
- syncs with the browser page.

## 1. Telegram bot (2 minutes)

1. Message **@BotFather**, send `/newbot` and copy the token. This is `TELEGRAM_BOT_TOKEN`.
2. Open a chat with your bot and press **Start**.
3. Get your numeric chat id. This is `TELEGRAM_CHAT_ID`. Use either of these:
   - **@userinfobot**
   - `https://api.telegram.org/bot<TOKEN>/getUpdates` after messaging your bot

## 2. Environment variables

| Variable | Default | What it does |
|---|---|---|
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | (none) | Required for alerts. Without them, alerts are only logged. |
| `BOT_API_TOKEN` | (none) | **Set this.** It protects `/export`, `/api/status`, `/api/import` and `/api/train`. Use any long random string. |
| `ENTRY_TIMING` | `hyper` | `turbo` (8s hold), `hyper` (12s), `aggro`, `early` or `late` (20s). |
| `MIN_GRADE` | `A` | `A`, `B` (A and B) or `C` (all). Same as the page. |
| `SIDE_MODE` | `both` | `both`, `short` or `auto` (the page's Auto-Edge). |
| `BIAS_ALIGN` | `false` | Same as the page's bias-alignment filter. |
| `NOTIFY_PRE_ALERT` | `false` | Sends a "CONFIRMING" ping when an A setup starts its hold. |
| `TG_BACKUP` | `true` | Keeps a pinned state backup in your Telegram chat (see section 4). |
| `REQUIRE_TRAINED` | `true` | No alerts until Deep-Train has produced a model. |
| `TRAIN_DAYS` | `22` | Days of 1m history to train on. The minimum is 20, as in the page. |
| `TRAIN_EVERY_HOURS` | `6` | How often the model is retrained. |
| `KALSHI_SETTLE_WAIT_SEC` | `180` | How long to wait for Kalshi's official result before settling on the USD proxy. |
| `DATA_DIR` | `./data` | Where `state.json` and `journal.json` are written. |
| `PORT` | `3000` | Railway sets this for you. |

## 3. Deploy on Railway

1. Push this folder (`bot.mjs`, `quant-core.cjs`, `index.html`, `package.json`, `seed_log.json`) to a private GitHub repo and create a Railway service from it. The start command is `npm start`.
2. Add the variables above.
3. Optional settings:
   - Health check path: `/health`.
   - `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=10`, so the bot can save and back up on SIGTERM.
   - `RAILWAY_DEPLOYMENT_OVERLAP_SECONDS=0`, so two copies don't both alert during a redeploy.
4. **Region:** Binance blocks US IPs (HTTP 451).
   - Deep-Train tries `data-api.binance.vision` first, then `api.binance.com`, then Coinbase. Training still works from a US region, just more slowly through Coinbase.
   - Live data never uses Binance.
   - If you want Binance taker-flow history in training, choose the EU West or Southeast Asia region.

Training runs in a worker thread, so feeds, Telegram and the health check keep running during it. On 22 days of bars it took about 10 s and 155 MB on a test machine.

## 4. No persistent volume (Railway Free Trial)

Without a volume, `state.json` and `journal.json` are wiped on every redeploy and restart. With `TG_BACKUP=true`, the bot handles this as follows:

- **Backup.** It saves a gzipped copy of the model, journal and record as a document in your Telegram chat and **pins** it.
  - It updates that same message after each settled call, after training and every hour, and tries once more on shutdown.
- **Restore.** After a redeploy it reads the pinned document back.
- **Keep it pinned.** If you pin something else over it, the next restore won't find it. The bot then starts fresh, retrains and makes a new backup.
- **Groups.** In a group chat, the bot needs admin rights to pin.

If you do add a volume, set `DATA_DIR=/data`. The disk copy is then used first.

## 5. Telegram commands

- `/status`: shows
  - BTC price, PTB and its source (KALSHI, USD-AVG, BAR-AVG or OPEN);
  - time left in the window, feed health and Kalshi odds;
  - the armed, confirming or blocked call;
  - model status and the live record.
- `/stats`: the live win/loss record and the last 6 calls. Backtest rows are not counted.
- `/train`: runs Deep-Train and the journal replay now. A `/train` sent while the bot was down is ignored.

## 6. Browser sync

1. Open `https://<your-app>.up.railway.app/#token=YOUR_BOT_API_TOKEN` once. The page stores the token and removes it from the address bar.
2. **Push Cloud** merges your browser's calls and journal into the bot.
   - The merge is by 15-minute window and the bot's own row wins, so nothing is learned twice.
3. **Pull Cloud** loads the bot's live record.
4. **Cloud Train** retrains the bot.

To download the log directly, open `/export?token=YOUR_TOKEN`. Add `&journal=1` to include the journal.

## 7. Endpoints

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /` | no | The predictor page. |
| `GET /health` | no | Minimal liveness. Full status with a token. |
| `GET /api/status` | token | Feeds, model, pending settlements, backup state. |
| `GET /export` | token | Call log (the same format as the page's Export). |
| `POST /api/import` | token | Merge a call log or journal from the page. |
| `POST /api/train` | token | Run Deep-Train. Concurrent calls share one run. |

The token can be sent as the `x-bot-token` header, as `Authorization: Bearer`, or as `?token=`.
