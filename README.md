# Spotter — BTC 15m Quant Terminal

24/7 Node.js cloud runner + web terminal for 15-minute BTC directional prediction (`3m-Hyper` only, `< 5m left` cutoff, `> 70¢` share cap, Coinbase live + Kraken mid + Kalshi `KXBTC15M` strike/settlement). Web-only: no Telegram, no third-party chat bridge.

## Deploy (Railway)

1. Push these 6 root files to your GitHub repo:
   `bot.mjs`, `index.html`, `package.json`, `package-lock.json`, `quant-core.cjs`, `seed_log.json`.
   (`README.md` and `opencode.json` are optional repo metadata. `data/`, `tools/` and `tests/` are local tooling and are not needed at runtime.)
2. Start command: `npm start` · Health check: `/health`
3. Set `BOT_API_TOKEN` in Railway **Variables** (any random secret string).
4. Open `https://<your-railway-url>/#token=YOUR_BOT_API_TOKEN` once in your browser to pair the UI.
5. Leave `ENTRY_TIMING` unset (locked to `hyper`), and `MIN_GRADE=A`, `MIN_REM_MINS=5`, `MAX_SHARE_CENTS=70`, `TRAIN_EVERY_HOURS=3` are the defaults.

## Verify before shipping

```bash
node --check bot.mjs
node tests/core.test.cjs
node tools/check_core_purity.cjs
python3 tools/verify_core_parity.py
python3 tools/check_inline_scripts.py
bash tools/smoke_test_bot.sh        # boots the headless bot on :3117
```

Optional quant benchmarks (downloads/caches 1m BTC bars under `data/`):

```bash
node tools/bench_oos.cjs            # win rate, BE, EV/trade, Brier, ≤70¢ execution zone
BENCH_DAYS=60 BENCH_END_DAYS_AGO=30 node tools/bench_oos.cjs   # independent OOS period
```

`quant-core.cjs` and `<script id="quant-core-src">` must stay byte-identical; after editing the core run `python3 tools/sync_core.py`.
