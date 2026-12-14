# Spotter project context for Astra and Fable

Spotter is a 24/7 BTC 15-minute directional terminal on Railway. It predicts World.xyz WXBTC15M outcomes. DFlow supplies CASH quotes on Solana. The goal is to investigate whether $6 net per week can be sustained after costs on a small account. The evidence so far falls short. Treat this as a research target. Report losses and zero-trade weeks, and never raise stakes to make a backtest hit the target.

## Start here

Astra, lead the offline work in research/. Fable, independently review data timing, accounting and tests, then challenge the conclusions. Use one writer per file. Each model should read this brief and the relevant source before working. Keep proposed changes in research/ until the user approves promotion. Do not deploy, sign, submit trades or change Railway settings.

## What you have

- app/ is the most recent local Proposal 5A source snapshot. The deployed Railway revision, account balance, API key availability and collector status remain unverified. Compare against the deployed commit before any release.
- bot.mjs houses feeds, training, API, World execution and SQLite risk accounting. index.html is the React 19 terminal. quant-core.cjs is shared with the inline engine between /*__QC_S__*/ and /*__QC_E__*/. Keep them synchronized. Preserve cloudHdrs(), routes, authentication and existing execution safeguards.
- Proposal 4 uses the first eligible call per window, Grade A, fewer than six reversals, freshness, bias and regime gates. Turbo checks minutes 2, 3, 4 and 6 in replay. Hyper checks 3, 5 and 8. research/shadow-eval.mjs is the older 4B profile comparison with synthetic pricing.
- app/Proposal-5A.md describes the opt-in dry-run collector, world-shadow.mjs and market-aware.mjs. 5A corrects World midpoint probabilities using earlier settled outcomes, starting at 100 labels with 20 of each class and retaining up to 500. Never seed its database with backtest observations.
- research/README.md and Weekly-guide.md explain the two replays. research/ contains frozen copies of the engine and probability module for reproducibility. Edit app/ only for separately authorized app work. No raw BTC bar archive, trained weekly models, live DFlow records or credentials are included.

## Operating assumptions

Use $23.50 starting CASH, flat $1 stakes, a maximum 70¢ worst-case price, at least five minutes left and a $5 UTC gross daily loss limit including pending reservations. The earlier $48.50 tiered sizing experiment was separate. Keep WORLD_AUTO_TRADE=false. Protect the independent persistent ledger, pre-sign checks and finalized balance reconciliation. Submission alone cannot establish a fill. Keep secrets in Railway. Node 24 with built-in SQLite and ws as the sole npm dependency.

## Evidence through 14 December 2026

The 13-week period starts 14 September at 08:30 UTC and ends 14 December at 08:30 UTC exclusive. Of 8,736 World windows, 2,634 had candidate signals and 2,522 had historical chart pricing. There were 622 eligible T0 calls before account limits. The 60.0% win rate fell below average modeled cost of 64.3¢. The previously reported DOWN advantage did not persist.

These are chart-based simulations. Historical executable $1 DFlow quotes and actual fills were unavailable. Reference assumptions use an eight-second delay, 1¢ premium and 3% fewer shares. Minute candles cannot verify continuous hold. Missing charts and unavailable features limit the analysis. Results group seven-day blocks from the dataset start, which differs from calendar weeks.

After five warmup weeks the next eight weeks produced these modeled results.

| Rule | Trades | Mean $/week | Worst $/week | Weeks at $6+ |
| --- | ---: | ---: | ---: | ---: |
| All Turbo | 338 | -1.27 | -10.38 | 1 |
| Spotter edge ≥3 percentage points | 157 | +0.11 | -5.87 | 0 |
| Offline 5A edge ≥3 points | 44 | -0.34 | -4.10 | 0 |
| Conservative adaptive screen | 0 | 0 | 0 | 0 |
| Forced weekly selection | 24 | +1.06 | -1.00 | 0 |
| lag3 | 53 | +1.38 | -0.72 | 0 |
| lag3 at 30 seconds | 129 | +1.91 | -6.26 | 2 |

The forced selector traded even when the screen failed. lag3 was picked retrospectively from 48 rules. These dates have already influenced development and cannot provide independent confirmation.

## First assignment — Proposal 5B

1. Reproduce the saved reports in a scratch copy. Audit whether the first affordable checkpoint consumes the window before the lag filter, and check settlement timing, price timestamps, fees and missing data. Compare the offline minute-based BTC change with the live rolling 60-second change.
2. Freeze lag3 as the primary shadow hypothesis. Require BTC to move in the proposed direction over 60 seconds, the same side's World midpoint to stay flat or fall over 60 seconds, and Spotter probability minus worst-case price to reach 0.03. Reject unavailable or stale inputs. Compare with the ordinary 3-point rule on the same opportunities. Keep the 30-second variant exploratory.
3. Build an offline scorer and tests for fresh, sanitized shadow observations. Track rejected quotes and missing routes alongside successful quotes. Use finalized World labels only when known. Separate chart proxies, executable quotes and fills. If fresh observations are absent, document the missing fields and test with clearly labeled fixtures.
4. Report trade count, weekly mean, median, worst, drawdown, guard blocks, zero weeks, fraction reaching $6 and uncertainty. Record the freeze date before evaluating new weeks. Give a go/no-go decision with evidence. Leave the live app unchanged.

## Reproduction

From research/ run node --test shadow-eval.test.mjs, node replay.mjs and node weekly.mjs in a scratch copy. The last two overwrite their local reports. From app/ with ws installed, use npm run check and node --test *.test.mjs. The package's npm test entry points to a missing legacy path. Check the extracted HTML module separately. Do not run npm start for offline tests.
