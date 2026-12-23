# Spotter

BTC 15-minute research terminal for World.xyz WXBTC15M markets. It runs 24/7 on Railway, collects quote-only DFlow shadow observations and **does not trade** (`WORLD_AUTO_TRADE=false`).

## Deploy on Railway

1. Push this folder to a GitHub repository (repository root = this folder).
2. Railway → New Project → Deploy from GitHub repo. Node 24 is selected from `.nvmrc` and `package.json`. In the service's Settings, set the start command to `npm start`, the healthcheck path to `/health` with a 120 second timeout, and restarts to On Failure with 10 retries. (Railway stops reading `railway.json` on 1 January 2027, so these settings live on the service.)
3. Add a **Volume** mounted at `/data`. The SQLite ledger and shadow database live there; without it they are lost on redeploy.
4. Copy the variables from `.env.example` into Railway → Variables. Set `BOT_API_TOKEN`, `DFLOW_API_KEY` and `SOLANA_RPC_URL` as secrets.
5. Open the generated domain. Enter `BOT_API_TOKEN` once (stored only in that browser), or open `https://<domain>/?token=<token>` once.

The 5B collector (`WORLD_SHADOW_5B=true`) quotes both sides at Turbo minutes 2, 3, 4 and 6 (quote-only, needs `DFLOW_API_KEY`) and stores them in `/data/world-shadow-5b.sqlite`. `ENTRY_TIMING` defaults to `turbo`; changing it forces a model retrain.

Pages: `/` dashboard (`/#sports` opens the sports tab) · `/legacy` previous full terminal · `/health` health check. API endpoints require the token (`x-bot-token` header or `Authorization: Bearer`).

## The dashboard

- Two tabs at the top: **Spotter** (World's 15-minute crypto markets) and **Spotter Sports**.
- One switch for both: Strict, More calls or Most calls. Each button shows its live win rate, or its past-test win rate until a live call has finished.
- Each coin card is its own tab. Click BTC, ETH, SOL, XRP or HYPE to see its chart, call, wins and losses, and call history. The two prices on a card open World.
- History has live calls and past tests, for one coin or all of them. The two are never added together.

## Board calls (Hyper5)

The board shows one up or down call per market for BTC, ETH, SOL, XRP and HYPE. `hyper5.mjs` reads Binance one-second prices, checks every 5 seconds from 0:30 to 10:00 into the round, and makes one call when the model is sure enough. A call never changes. It cannot quote, sign or trade.

| Setting | Win rate on past World results | Calls a day | Buying every call, per $1 share after World's fee |
|---|---|---|---|
| Strict 92% | 92.3% of 37,336 | 245 | -2.5¢ |
| More calls 85% | 85.9% of 54,291 | 357 | -3.3¢ |
| Most calls 80% | 81.3% of 63,240 | 416 | -4.0¢ |

World already prices these calls in, so buying them all loses money. Each call shows a limit, the most it is worth after the fee if its confidence is right. Bought 10 seconds after the call, calls within the limit lost 0.6¢, 1.1¢ and 2.4¢ a share, and calls over it 3.3¢, 4.2¢ and 4.7¢.

World's fee is inside the fill price: you pay `ask / (1 - 0.11 * (1 - ask))`, measured on public trades on 22 December 2026. Until then this file used a harsher formula, which is where the older figures of 6¢ to 7¢ came from.

Live calls and World's official results go to `/data/hyper5-calls.ndjson`. The file starts empty and is never filled from a replay. Calls that appear more than 12 seconds late, such as after a restart, are shown but not counted. Candles count 2 seconds after they close, because Binance can still change them before that.

`GET /api/hyper5?mode=strict|main|max&list=live|past&page=0&coin=SOL` lists calls (leave out `coin` for all five). `GET /api/terminal?coin=SOL` adds that coin's price chart.

## 70¢ or less

One call per 5-minute, 15-minute and 1-hour market (1 hour: its last 15 minutes), made only while World shows 70¢ or less. It never changes, and World's official result settles it.

| Past tests, November to December 2026 | Bitcoin | ETH, SOL, XRP, HYPE |
|---|---|---|
| Right | 86.6% of 868 | 84.6% of 1,230 |
| Calls a day | 26 | 36 |
| World's price at the call | 60¢ on average | 56¢ on average |
| Still 70¢ or less one second later | 5.6% | 16.5% |

Each rule was fixed first and scored once. Most of these prices last under a second, so **nobody clicking by hand gets these win rates**. In the older five-coin test, about 4 or 5 calls a day were still 70¢ or less five seconds later, and 70% to 72% of those were right.

**Bitcoin** (`btc70.mjs`, `btc70-engine.mjs`) has its own model since 23 December 2026. It looks at every Binance trade and every change of World's price. The model says what World's own price will be 3 to 7 seconds later, and that number is the chance shown. How sure it has to be follows the last 12 and 24 hours, between 76% and 88%, so that quiet days still get about 26 calls. In the test 31 of 33 days had 20 or more, and the slowest had 19. World's record has one price a second, so the test tried ten moments after each of them, which gave as many openings as watching every trade did on 8 recorded hours. On prices that were certainly there at the moment of the call, 91% to 93% were right, at 6 to 11 calls a day. The test days had been used once before, for the older rule, so the live record is the cleaner proof. It starts from zero: older Bitcoin calls stay in the file but are not counted.

**The other coins** (`cap70.mjs`) are looked at once a second and called when the model is at least 82% sure (79% on 1 hour).

### Automatic buyer

`cap70-buyer.mjs` looks at the same markets at every Binance trade and every change of World's price. It starts in **practice**: no wallet and no orders. It writes down what World's price was 0.2 to 1 second after each pick and how the market ended, in `/data/cap70-buys.ndjson`. The page counts a pick as bought if the price was still 70¢ or less 0.4 seconds later. That is a guess at how long an order takes, and only real orders can show the true figure.

Real orders need three things on the server, and nothing on the page can turn them on:

- `WORLD_LIVE_OK=yes`, set only once World has agreed. World's terms list places where its services may not be used, and Singapore, where the server runs, is one of them.
- `SOLANA_PRIVATE_KEY` for a wallet used for nothing else, with CASH and a little SOL.
- `CAP70_BUYER=live`.

It then buys $1 at a time, at most once per market, with a hard limit of 70¢ on World's page. It takes every order apart and checks it before signing. It stops for the day at $5 lost and for good at $10 lost, counting money in open markets as lost, and it also stops after 60 orders in a day or 4 errors in a row. `CAP70_BUYER=off` turns practice off too. `WORLD_AUTO_TRADE` has nothing to do with it and stays off.

`GET /api/cap70` returns calls, the record and the buyer. `GET /api/cap70/calls?list=live|past&page=0&coin=SOL` lists calls. `POST /api/cap70/buyer` with `{"stop":true}` or `{"stop":false}` stops real orders or lets them go on.

## Spotter Sports

Calls on World's game-winner markets in 18 leagues: NBA, NFL, NHL, MLB, college basketball and football, and 12 soccer leagues. `sports.mjs` blends World's price with Kalshi's public price, looks every 15 minutes for the day before a game and every minute of play, and calls a side once it is sure enough two checks in a row. World must still sell that side at 97¢ or less with at least $1 on offer, confirmed in its live order book. There is one call per game and setting, and it never changes. World's official result settles it, and a game without exactly one winner counts neither way. It reads public prices, scores and results only. It cannot quote, sign or trade.

| Setting | Right in past tests | Calls a day | Buying every call, per $1 share after World's fee |
|---|---|---|---|
| Strict 92% | 92.3% of 1,883 | 45 | -1.8¢ |
| More calls 85% | 86.9% of 2,246 | 54 | -2.3¢ |
| Most calls 80% | 83.3% of 2,314 | 55 | -2.1¢ |

The rule was fixed on the first half of World's sports history (2,732 games) and scored once on the second half (2,741 games). Calls a day are for 8 to 21 December and follow the schedule, from 12 on a quiet day to about 145 on a busy one. Confidence ran 2 points high: Strict calls said 94% and were right 92.3% of the time. Four versions that waited for a cheaper price also lost money, so **a high win rate here is not a profit**.

Live calls go to `/data/sports-calls.ndjson`. The file starts empty and is never filled from a test. Past-test calls ship in `sports-past.json.gz`. The frozen rule and the checked team-name list are in `sports-model.json`, and `sports.test.mjs` fails if the rule changes. Each league is asked for prices every 25 seconds while a game is on, less often otherwise, and slows down after an error. If Kalshi is unavailable, World's price is used alone.

`GET /api/sports` returns games, calls and the record. `GET /api/sports/calls?mode=strict|main|max&list=live|past&page=0` lists calls.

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

## 6.2 Mean reversion diagnostics

Run `node research/replay62.mjs /path/to/Spotter-T3/research` to regenerate backtest62.json from the same frozen T0 candidates and World chart archive. No DFlow or Binance data is needed for this replay. GET /api/research/62 requires the existing bot token. The new paper accounts share the 6.1 feed and finality checks, use distinct strategy names and start at the next complete contract after initialization. They do not modify the trade executor.

The control fades BTC and World moving together. The standalone filters are a 10–40¢ modeled purchase price, World midpoint at least 5 points above the model on the original side, a slower directional dollar move than in the preceding minute, and excluding TREND. Filtered requires the band, CHOP or EXPAND, and either slowing or overreaction. The mix alternatively takes a directional lag entry with 3 points of edge when World is flat or falling. One account and one entry per contract across both legs. Lower limit repeats the mix with a $2.50 daily gross ceiling (or lower configured cap). This last sensitivity was added after examining the other seven rules. Stakes remain $1 plus a modeled cent. Market regime is a proxy for market conditions, not a measured volatility forecast.

Chart pricing and risk assumptions follow 6.1. The nine price shocks add 0–2¢ before the share haircut. Each reprices all opportunities, so eligibility, path and funding may change. Removing top gains subtracts those profits without resequencing the trades. Price and regime tables describe funded entries. Student intervals assume independent weeks, with no selection adjustment. For the depletion diagnostic, 1,000 seeded draws sample 13 entire entry-opportunity weeks with replacement. Move each settlement by the same offset as its entry, preserve UTC day boundaries and rerun the account. Count a path if settled cash falls below $1.01. This small historical sample cannot establish a future probability of ruin.

The expanding weekly selector starts after five weeks. It compares the first seven stressed accounts using only settlements known before each fold, requires 30 settled trades and positive total profit, and otherwise skips. Ties follow declaration order. Base and stress readouts have separate continuous bankrolls across weeks 6–13. The rules were informed by this same archive. Separate fresh weeks and executable quotes are required for validation.

## 6.3 Independent paper signals

Starts on the first full contract after installation when P6 is enabled. Inspect the authenticated Collectors view for per-sample diagnostic counts (not counts of missed trades), latest outcomes, pauses and funding blocks. The World book is shared. The independent module runs before any model, key or Grade A checks. Only the separate 6.1 MR comparison retains the earlier filter. No callbacks to trading infrastructure are supplied. The 6.2 rules and account limits are unchanged.

Momentum follows a composite BTC move of at least five basis points in 60s. Reversal fades it when World YES moves at least five percentage points with BTC. Lag follows BTC if YES stays flat or moves against BTC. Mix combines Lag and a 10–40¢ reversal. Flow follows net taker volume on Coinbase in the preceding minute. Fresh synchronized BTC feeds, valid World books, eight-second holds, 70¢ maximum and five minutes remaining apply. A first sustained opportunity consumes each strategy window. All variants keep a separate $23.50 balance, $1 nominal debit and 1¢ fee assumption. The alternative daily cap is $2.50, two consecutive settled losses pause for one hour, or a $4 fall from the running settled high pauses for 24 hours and resets the drawdown reference. Each intervention runs separately.

Regenerate with python3 research/flow.py followed by node research/replay63.mjs /path/to/Spotter-T3/research. The authenticated /api/research/63 report uses the same historical chart and price assumptions as 6.1. Binance flow substitutes for Coinbase. The five new rules scan every priced candidate in the supplied archive before the additional T0 gate. That archive is still restricted to selected checkpoints and cannot establish performance in previously unseen windows. 6.1 MR uses the original T0 subset. Cost curves rerun every account with and without the cash constraint. The latter can go negative, retains the daily reservation limit and is strictly an offline diagnostic. Intervals use 13 weekly observations without selection or serial dependence corrections. Later weeks are descriptive only.
