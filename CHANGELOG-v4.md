# v4 changes and test results

Everything from v3 is kept:

- `3m-Hyper` default and `pm_btc_entryTiming` persistence;
- `MIN_REM_MINS=5` late-window cutoff;
- Cloud Bot main-card lock and the `/api/status` live pill;
- `/export?model=1` model sync;
- `day+label` dedupe;
- `BOT_API_TOKEN` auth;
- zero-DOM `quant-core.cjs`.

`index.html`'s `#quant-core-src` is still byte-identical to `quant-core.cjs`.

None of these changes has been measured against live results yet. They change how the bot learns from losses, not how it picks calls, so the win rate has to be judged on new live calls after the reset.

## 1. Loss learning (`quant-core.cjs`, used by both the bot and the page)

### Online update weighted by market surprise: `marketSurpriseScale`, `onlineLearnUpdate`

The v9 step was `(p − y)·|p − y|`, so a loss moved the weights the same amount whatever the market thought. v4 compares the model's error with the market's error, using the share price paid as the market's probability for the called side. The step is multiplied by `clamp(1 + 0.9·(modelErr − mktErr), 0.55, 1.6)`.

- **Loss at a cheap share** (for example 25¢) when the model said 70%: the market was right and the model was wrong, so the step grows (×1.4).
- **Loss at an expensive share** (for example 85¢) when the model said 62%: the market was even more wrong, so this was a tail event and the step shrinks.
- **Win the market underpriced:** a small nudge only.
- **No share price** (older rows): the scale is 1, exactly the v9 update.

### Anchor drift guard

The pull back toward the Deep-Train `anchorWeights` now grows with the square of the distance, up to 4× at the edge of the band. Near the anchor it is unchanged.

- Test: 500 losses in a row at 70% confidence leave the weights at 0.26 from the anchor, inside the 0.35 band.
- Before this change, that test parked them at the band edge.

### Autopsy modes: `diagnoseCallLoss`

Three new failure tells:

- **TREND exhaustion:** a TREND call that was stretched from PTB (`chaseStretch`), had a low 15m efficiency ratio, or had stale freshness.
- **EXPAND fade:** an EXPAND call whose taker flow (CVD) stopped or turned against it.
- **Fought the market:** the bot paid 40¢ or less for its side.

Other changes:

- The borderline PTB-Z cushion now depends on the regime: TREND 0.05, EXPAND 0.08, CHOP 0.10.
  - CHOP needs the widest cushion because price oscillates through the PTB.
- The autopsy line shows `paid XX¢`.

The autopsy only reads values from the entry snapshot and the window's settled path, so nothing comes from after the window.

### Loss nudge: `updateRegimeLossAdj`, new `regimeLossDz`

- **Two layers.** Each regime has a regime-wide nudge (+0.02 per clustered loss, capped at 0.08). It also has a nudge for each direction (+0.03, capped at 0.10). The combined nudge is capped at 0.15.
  - So a run of failed TREND shorts tightens TREND shorts much more than TREND longs.
- **Clustered losses only.** A single loss never tightens anything: it takes 2 losses in the last 4 calls.
- **Wins relax it.** A win multiplies its regime's nudge by 0.6 and its direction's nudge by 0.5.
- **Time decay.** The nudge halves every 6 hours. If the nudge blocks every entry so nothing settles, it still wears off and can't starve good setups.
- **Older data still works.** Nudges saved by earlier versions still load; rows without a direction use the old rule.

### Journal replay: `replayJournalLearning`

The replay passes the direction and the share price, so a rebuild learns exactly like the live settle did.

## 2. Entry time and share price

| Where | What shows |
|---|---|
| Telegram ARMED | `Entry: 14:03:44 NZT \| Share: 56¢ (Kalshi ask)` |
| Telegram WIN / LOSS | `Entry: … \| Share: 62¢ → +38¢/share` under `PTB → Close` |
| `/status`, `/stats` | Entry time, share price, per-share result |
| Site Cloud Bot pill and locked main card | `Entry 14:06:47 · Share 56¢` |
| Auto-Logged 15m Calls rows and export | `12:05:07 · 62¢ +38¢`, plus `armTimeStr`, `entryShareCents`, `entryShareSrc`, `shareResultCents` fields |

The share source order is:

1. the Kalshi ask, when the book is fresh and the spread is 12¢ or less;
2. otherwise the Kalshi mid;
3. otherwise the page's model estimate, `normCDF(PTB-Z × 0.92)`.

When the page arms a call itself, it uses the same rule.

## 3. Clean W/L reset

`seed_log.json` is now empty:

```json
{ "windowHistory": [], "lossAutopsies": [], "regimeLossAdj": null }
```

The three ways to reset are `POST /api/reset` (token required), `/reset confirm` (or `/reset retrain`) in Telegram, and the **Reset W/L** button on the site.

Each reset:

- clears the history, autopsies, learn stats, settled wins, learned ts, pending settles, the active call and the journal;
- sets `regimeLossAdj` to null;
- puts the online weights back on the Deep-Train anchors;
- overwrites the pinned Telegram backup right away.

The trained model is kept. Three more protections:

- **No re-import.** The bot stores `resetAtMs`, so rows from before the reset can't be imported back. A browser that hasn't seen the reset can't push its old loss nudges back either.
- **Every browser follows.** The page clears `pm_btc_winHistory`, `pm_btc_lossAutopsies`, `pm_btc_learnStats`, `pm_btc_regimeLossAdj`, `pm_btc_learned_ts` and the MemoryDB journal. Other open browsers do the same when their status poll (or Pull) sees a newer `resetAtMs`.
- **No replays.** A `/reset` sent while the bot was down is ignored on boot, just like `/train`.

## Bugs found and fixed along the way

- **Late-settled calls dropped from the site.** When two windows settled late (after a restart), both rows got timestamps in the same 15-minute bucket, and the site's dedupe dropped one of them.
  - Bot rows now carry `winId`, and the page dedupes by it.
  - Late timestamps are capped so older pages bucket them correctly too.
- **Replayed reset.** A `/reset confirm` still in Telegram's queue could replay after a restart that lost the update offset. It is now skipped.

## Tests run

- **Syntax.**
  - `node --check` passes on `bot.mjs` on Node 22 and Node 18.
  - All 5 inline scripts in `index.html` parse.
  - The core runs in a bare VM, with no window, document, process, require, `Date.now` or `Math.random`.
  - The `#quant-core-src` block is byte-identical to `quant-core.cjs`, and all 34 core functions resolve in the page.
- **Core unit tests:** 26 of 26 pass. They cover:
  - surprise-scale cases for LONG and SHORT, clamps, and v9 equivalence;
  - drift equilibrium;
  - direction-specific nudge, caps, 6h half-life, win relax, and old-format nudges;
  - each new autopsy mode, late reversal still taking priority, and the regime cushions;
  - replay determinism, order independence, and use of the share price.
- **Bot against mock Telegram, Kalshi and Coinbase:**
  - ARMED message with Kalshi ask 56¢;
  - LOSS `−38¢` and WIN `+38¢` messages;
  - `/stats` and `/status` fields;
  - 401 without a token on `/api/status` and `/api/reset`;
  - `/reset` asks to confirm and `/reset confirm` resets;
  - pinned backup overwritten with an empty log;
  - stale import rejected;
  - web reset;
  - redeploy with a wiped disk restores 0W-0L with the model still trained.
- **Site in headless Chrome:**
  - the pill shows Entry/Share;
  - history rows show `12:05:07 · 62¢ +38¢`;
  - Reset W/L clears the server, the five localStorage keys and the journal;
  - a second open browser holding an old log resets itself within one poll;
  - no page errors.
