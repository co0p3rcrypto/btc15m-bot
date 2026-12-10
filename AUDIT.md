# bot.mjs audit: bugs and edge cases found (v1 → v2)

Severity: **[H]** wrong signals, wrong results or silent outage · **[M]** reliability or data integrity · **[L]** hardening.

## 1. Quant and signal parity with index.html

`quant-core.cjs` is byte-identical to `#quant-core-src` and pure: no `window`, `document`, `localStorage` or `state`. It also loads in an empty VM sandbox. The divergence was all in bot.mjs:

- **[H] obRatio was on the wrong scale.**
  - The bot passed `bid/ask`, clamped to 0.2–5. The core and index.html expect `bid/(bid+ask)` in 0–1.
  - The core's Orderbook vote fires LONG above 0.53, so the bot's orderbook vote was LONG almost all the time.
  - The book was also Binance USDT depth20, while the page uses the Coinbase top-20 plus ticker top-of-book blending.
  - **Fixed:** Coinbase L2 top-20, refreshed every 10 s, with the page's `refreshTopOfBookFromTicker`. A book older than 2 minutes counts as neutral (0.5).
- **[H] `regimeVoteBoost` was missing.** The page multiplies each weight by `REGIME_VOTE_BOOSTS[regime]` before computing `signedNet` and `dominantScore`. That changes the B-grade rule (`dominantScore ≥ 2.0`). **Fixed:** the same table and the same code.
- **[H] Live CVD was scaled differently.**
  - The bot sent `cvd15m / avgVol15 × 12` as a raw value, and the core divided it by `avgVol×4` again, so it was normalized twice.
  - There was no span gating either.
  - **Fixed:** the page's `computeWsCvd`. `cvd12m` is pro-rated to 720 s (coverage clamped to 240–720 s), with `n ≥ 25` and a span of at least 60 s; the divergence override needs at least 300 s.
- **[H] The live price series was mixed.**
  - Binance USDT kline bars got `+usdAdj`, but REST history bars and the 6-hourly retrain bars (`state.candles1m = bars.slice(-900)`) were raw USDT.
  - The series had a USDT/USD seam. PTB-Z was measured against a USD Kalshi strike, and `usdAdj` was re-estimated from bars that were sometimes adjusted and sometimes not.
  - **Fixed:** Coinbase BTC-USD bars, the same as the page: a 900-bar REST seed, a 60 s refresh, and live `ticker`/`matches` through `applyLiveTick(blendUsdIndexTick(p))`.
- **[M] `remMins` floor was 0.05 instead of the page's 0.35.**
- **[M] `learnStats` drifted from the page.**
  - The bot counted up/down live results. The page takes `upTotal`, `upWins`, `dnTotal` and `dnWins` from Deep-Train, and live settles only add `windows`, `wins`, `aTotal` and `aWins`.
  - Training never copied `res.learnStats`, so `SIDE_MODE=auto` used the seed counts.
- **[L] Smaller parity gaps.**
  - `computeGradeForSignal` defaulted the profile to `hyper`; the page uses `turbo`.
  - `MIN_GRADE=C` and `BIAS_ALIGN` weren't supported.
  - Bad `ENTRY_TIMING`, `MIN_GRADE` and `SIDE_MODE` values were accepted without a warning.
- **Unchanged:**
  - `pendingSignalHold` (8 / 12 / 20 s, reset on a direction change);
  - the arm snapshot;
  - `onlineLearnUpdate`, `diagnoseCallLoss` and `replayJournalLearning`, which come from the shared core.

## 2. Training

- **[H] `res.anchorWeights` and `res.anchorContWeights` don't exist,** so the anchors were saved as `undefined`.
  - `onlineLearnUpdate` then uses the current weights as the anchor. The ±band and the L2 pull never hold the weights back, and they random-walk over weeks.
  - `replayJournalLearning` never had matching anchors, so the journal replay silently did nothing.
  - **Fixed:** the anchors are copies of `res.weights` and `res.contWeights`, as in the page.
- **[H] `res.bias` was ignored.** The fitted intercept was dropped, which skews every probability. Also, `res.lateWinPct` doesn't exist, so `/train` always reported "OOS 0.0%".
- **[H] Training ran on the main thread** (about 8–15 s, longer on a shared vCPU).
  - During that time no WebSocket messages, ticks, Telegram polls or health checks were handled.
  - At startup it ran before the tick loop and Telegram polling began.
  - **Fixed:** `worker_threads` with a heap limit and a timeout. Measured at 155 MB RSS on 22 days of bars, which fits the 0.5 GB trial cap.
- **[H] Binance blocks US IPs (451).**
  - On Railway's US regions, history returned `[]`, training never ran, `candles1m` stayed empty, and `tick1s` returned early forever. The bot still said "Online". **That is a silent total outage.**
  - **Fixed:** history from `data-api.binance.vision`, then `api.binance.com`, then Coinbase. Each source fails over.
- **[M] Only 3,600 bars (2.5 days) were used.** The page refuses to train on fewer than 28,800 (20 days). Now `TRAIN_DAYS` defaults to 22 with a 20-day minimum.
- **[M] There was no train lock.** `/train`, `/api/train`, the startup train and the 6-hour timer could overlap. Now there is one shared promise, concurrent callers get the same result, and a failure backs off before retrying.
- **[M] Calls were alerted from untrained defaults** (19×0.5 weights and empty `contWeights`). Now the page's defaults are used, and alerts are paused until a model exists (`REQUIRE_TRAINED`). A Telegram warning goes out if training fails.

## 3. Kalshi PTB and settlement

- **[H] Settlement wasn't Kalshi's rule.**
  - It used `lastC > ptb`, where `lastC` was the first USDT+adj trade of the *next* window.
  - Kalshi settles YES when the 60 s average at close is at or above the strike, so ties go UP.
  - **Fixed:** a settlement queue per window.
    1. Poll `GET /markets/{ticker}` for `result` and `expiration_value`, for up to `KALSHI_SETTLE_WAIT_SEC`.
    2. Otherwise compare the 60 s composite-USD average before close with the window's Kalshi strike, using `≥`.
    3. Otherwise use the close of the last 1m bar.
  - The source is shown in the journal and in Telegram.
- **[H] Kalshi's integer `yes_ask` and `no_ask` fields are gone** (the API returns `*_dollars` strings), so the odds were always null. Now they are parsed from `yes_ask_dollars` and the other `*_dollars` fields.
- **[M] The strike wasn't tied to a window.**
  - `floor_strike` was applied to whatever window was current when the response arrived, with an 8% sanity band, and `ptbWindowId` was written but never read.
  - **Fixed:** strikes are keyed by the market's `close_time`, so window N's strike can only be used by window N, with a 1.5% band.
  - The PTB rank is KALSHI > USD-AVG (60 s average before the open) > BAR-AVG > OPEN, never downgraded within a window.
  - Each call stores its ticker and PTB source.
- **[L] Wasted Kalshi requests.** The `live_data` request ran every 3 s, was never used, and had no in-flight guard. It's removed, and the poll now has a guard.

## 4. Races, double counting and state

- **[H] Double settlement.**
  - `tick1s` was async and ran from `setInterval` with no reentrancy guard. `settlePreviousWindow` did all the learning and journaling, then `await sendTelegram()` (no timeout), and only then set `currentWindowId` and cleared the call.
  - Any Telegram reply slower than 1 s (or one that hung) made the next tick settle the same call again. That meant duplicate online updates, duplicate journal rows and duplicate WIN/LOSS messages, repeating every second while Telegram hung.
  - **Fixed:** the tick is synchronous and guarded, Telegram goes through a fire-and-forget queue, and a persisted `settledWins` set makes settlement exactly-once per window.
- **[H] Journal replay double-counted on every restart.**
  - `learnedTs` was capped at 200 while the journal kept 500 rows. The startup replay re-applied every row past the 200 newest, then they were trimmed again, and the cycle repeated on each restart.
  - **Fixed:** `learnedTs` holds 500 plus a floor timestamp, and replay is limited to the newest 80 rows (as in the page). Tested: a restart replays 0 rows.
- **[H] No persistent volume (Free Trial).** Every redeploy wiped `state.json` and `journal.json`: the model, the learning and the live record. **Fixed:** an optional pinned, gzipped Telegram backup that is restored on boot (`TG_BACKUP`).
- **[M] An armed call was lost on restart.** `activeWindowCall` and pending settlements were not persisted, so a restart mid-window lost the call or re-armed the window. Now they are persisted, and a window that closed while the bot was down is settled on boot.
- **[M] The record counted backtest rows.** `seed_log.json` has 49 rows but only 31 are live, so the bot showed 43W-6L instead of 28W-3L. Now only live rows count.
- **[M] `/api/import` was unauthenticated and destructive.**
  - It overwrote the bot's journal and history and recomputed `learnStats` from them.
  - **Fixed:** a `BOT_API_TOKEN` check (timing-safe), and a merge with sanitizing. The merge is by window and the bot's row wins, so a window called on both sides is never learned twice. Incremental replay follows.
  - `/api/train` and `/export` are now behind the same token.
- **[M] Oversized request bodies were still buffered.** After rejecting a body over 5 MB, the server kept appending chunks. Now it stops reading and returns 413.
- **[M] A corrupt journal was silently replaced.** `appendJournalRow` re-read the file, and a corrupt file became `[]`, wiping the journal on the next settle. Now the journal is kept in memory and a corrupt file is moved aside.
- **[M] No SIGTERM/SIGINT handling.** Now the bot saves to disk, attempts a backup (about 3 s), closes the sockets and the server, and has a hard-exit timer. `unhandledRejection` and `uncaughtException` are logged.
- **[L] Server hardening.** `createReadStream` had no error handler, so a missing file could crash the process. Unknown routes returned 200 with health JSON. Request and header timeouts are now set.

## 5. Feeds, memory and keepalive

- **[H] No watchdog for half-open sockets.** Node 22's global WebSocket has no ping, so a dead TCP connection never closed and the feed froze. Now every socket has a message-age watchdog (heartbeat channels on Coinbase and Kraken), `ws` pings, terminate, and exponential backoff with jitter (1 s to 60 s). The `ws` package is preferred over the global WebSocket.
- **[M] Fixed 2.5 s reconnects to Binance**, which returns 451 forever on a US region. Binance WebSockets are no longer used.
- **[M] Unbounded trade-filter work.** Once `wsTrades` passed 4,000, a full array filter ran on every trade, and there was no `trade_id` dedupe. Now it is a bounded 8,000-entry buffer with time pruning, as in the page, plus a 512-entry trade-id dedupe.
- **[M] A stale spot could persist forever.** `getCompositeUsdSpot` returned the last `usdSpot` forever after both feeds died. Now it returns 0 when stale, and staleness comes from the Coinbase tick age, as in the page.
- Confirmed correct: Coinbase `side === 'sell'` means a taker buy (+size).

## 6. Telegram

- **[H] No HTML escaping.** Regime, labels, block reasons and autopsy lines (including anything imported through `/api/import`) went raw into `parse_mode: 'HTML'`. A single `<` or `&` produced a 400 and the alert was lost. Now everything dynamic is escaped, and on a "can't parse entities" error the message is resent as plain text.
- **[H] `sendTelegram` had no timeout or 429 handling** and was awaited inside the tick. Now a queue sends about 1 message per second with a 10 s timeout, honours `retry_after`, and retries 5xx errors with backoff.
- **[M] `getUpdates` problems.**
  - It had no timeout, so one stalled request stopped command handling for good.
  - Errors were swallowed, and the 409 from a deploy overlap was invisible.
  - `/train` was awaited inside the loop, which blocked polling.
  - The offset reset to 0 on restart, which could replay old commands.
  - `/cmd@BotName` wasn't recognized.
  - **Fixed:** a 40 s abort, backoff, 409/401/429 handling, async commands, a persisted offset (per bot token), pre-boot `/train` messages ignored, and `@botname` handled.

## Not changed

- **index.html:** only the cloud-sync fetches changed. They now send `x-bot-token`, which is read once from `/#token=…`. `#quant-core-src` is unchanged.
- **quant-core.cjs:** unchanged.
