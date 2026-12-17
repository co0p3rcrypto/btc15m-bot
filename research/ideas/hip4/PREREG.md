# H4: Hyperliquid HIP-4 outcome markets vs the Deribit smile (pre-registered)

Written 2026-12-17 ~02:15 UTC (commit 5c6749c, 02:15:52 UTC). The forward recorder (`hip4_ws.mjs`) started at 02:13 UTC. No recorded outcome has settled yet, and none of the evaluation below has been run.

## Why look here

HIP-4 is Hyperliquid's native binary-outcome venue, live since May 2026 and usable from NZ. Fees follow the spot schedule and are charged only on close or settle, so they come to about 0.07–0.14% of value. World costs about 3% + 1.5¢ per leg. On HIP-4, an edge of 1–2¢ against fair value would therefore be real money, where on World it is eaten by costs.

Several deployers (`skew`, `out`, `fox`, plus the canonical recurring dailies) quote BTC/ETH binaries, ranges and touch markets with expiries from 5 minutes to 2 weeks. Deribit's option smile gives an independent fair value for all of them.

## What the exploratory snapshot showed (2026-12-17 ~02:05 UTC, `data/snap1.json`)

This snapshot was used only for description. It is not part of the test.

- **Sports books:** extremely tight. Soccer three-way YES ask sums are 0.999–1.010, with spreads down to 0.005¢. No edge after fees.
- **BTC/ETH books:** most asks sit above the smile fair, which is the normal market-maker spread. A few showed positive edge:
  - canonical BTC daily (06:00): +2.2¢;
  - long-dated BTC touch NO: +1 to +4¢, but the touch model is approximate;
  - two 5–6-minute markets: +6 to +9¢, but the model is crude at those horizons.
- **Structure:** no YES+NO ask sums below 1 and no bid sums above 1.

## Hypothesis

Taking HIP-4 asks that sit at least X below the Deribit-smile fair earns money at settlement, after fees.

## Data

`data/ws1.jsonl` (and later files from the same recorder), starting 2026-12-17 02:13 UTC. It holds:
- top-of-book changes for every live BTC/ETH outcome settling within 48 h, plus touch markets;
- Hyperliquid perp BBO;
- Deribit smiles every 5 minutes;
- settlements from `settledOutcome`.

## Fair value (no future information)

At each book update time t:
- **Spot:** the last perp BBO mid logged at or before t.
- **Smile:** the last Deribit smile logged at or before t.

Using those inputs (`fair.mjs`):
- **Binaries:** smile-adjusted digital, N(d2) − vega·dσ/dK. The smile is read at the strike with the same moneyness; the vol comes from the first Deribit expiry at or after settlement.
- **Ranges (scalar):** (C(L) − C(H))/(H − L).

Side fair values: YES/Long = fair; NO/Short = 1 − fair.

## Rule (k = 2 variants, X ∈ {0.02, 0.04})

**Entry trigger.** For each outcome side, at each top-of-book update, enter when all of these hold:
- edge = side fair − best ask ≥ X;
- time to settlement is between 2 minutes and 48 hours;
- best ask × size ≥ $10 (Hyperliquid's minimum).

**Entry limits.** At most one entry per (outcome, side) per 10 minutes.

**Fills.** Base fill is the ask. The stress fill is ask + 0.5¢, capped at 0.999.

**PnL per share.** PnL = settle value − fill − 0.0014 × settle value. The fee charge is double the spot taker rate on settlement, which is conservative. Touch markets are excluded because they settle 1 Jan.

## Statistics and pass criteria

Each outcome counts as one observation (the mean PnL of its entries). The rule passes, for a given X, only if all of these hold:
- at least 60 outcomes with entries;
- mean PnL > 0 at both the base and the stress fill;
- t > 2.4 across outcomes;
- sign-flip permutation p ≤ 0.025 (0.05/k);
- positive in both halves of the window, split by settlement time;
- not carried by a single venue: results are reported by venue, and a pass needs at least 2 venues positive.

The evaluation runs once at least 24 h has been recorded and at least 100 BTC/ETH binary or range outcomes have settled.

## Secondary (descriptive, no pass/fail)

1. **Quote staleness.** After perp moves of 0.1% or more within 10 s, how long HIP-4 asks stay at least 2¢ below the new fair.
2. **Cross-venue ladder violations.** For the same asset and the same expiry minute, with K1 ≤ K2: cases where YES ask(K1) + NO ask(K2) < 1, and how long they persist.
3. **Calibration.** Smile fair at entry versus settled outcomes (Brier score), against the HIP-4 mid's Brier score.

## Constraints

Read-only. Nothing is signed or sent. A pass leads only to a proposal for a small live test, which needs the user's explicit approval and their own Hyperliquid wallet.

## Amendment 1 (2026-12-17 02:17 UTC, commit 9c932cd, before any evaluation)

Deribit also lists linear SOL_USDC and HYPE_USDC options. The recorder was therefore restarted at 02:17:18 UTC as `data/ws2.jsonl` (books) and `data/trades2.jsonl` (trades), now covering BTC, ETH, SOL and HYPE. `ws1.jsonl` (02:13–02:17, BTC/ETH only) is kept and used together with ws2.

**H4b.** The same rule on SOL/HYPE outcomes, using the matching Deribit linear smile. It is evaluated and reported separately from BTC/ETH (H4) under the same pass criteria. It counts as its own family, so k = 2 within it.

**Trades.** `hip4_trades.mjs` logs every public trade with its aggressor side. This feeds secondary analysis 4.

**Secondary 4 (descriptive).** Taker markout against the smile fair at trade time, and settlement PnL for the passive side. The question is whether makers on HIP-4 are paid, which would make a quoting strategy worth designing.

## Amendment 2 (2026-12-17 02:19 UTC, commit 7e54a68, before any evaluation): H4c final-window rule

Several deployers settle on a price averaged over the last N seconds (`seconds:N` in the spec: skew 90 s, out 60 s, fox 60 s). Canonical dailies interpolate the mark at T, so N = 0 for them. Inside the final minutes, part of that average is already known. A model that uses this knowledge can be sharper than the plain digital.

**Model** (σ = Deribit smile vol at the strike, σ$ = σ·S per √year, r = time remaining in years, w = N seconds in years):
- **Before the window opens** (t < T − w):
  - A ~ N(S_t, σ$²·(T − w − t) + σ$²·w/3).
- **Inside the window:**
  - A = (observed integral of mid from T − w to t + r·S_t)/w, plus noise with variance σ$²·r³/(3w²).
- **Fair value:** fair YES = Φ((m − K)/√v), using the perp BBO mids logged up to t only.

**Rule** (k = 2, X ∈ {0.03, 0.06}):
- **Entry window:** from T − 120 s to T − 5 s, buy a side when fair − ask ≥ X and ask × size ≥ $10.
- **Entry limit:** at most one entry per (outcome, side) per 30 s.
- **Fill check:** the entry counts only if the logged ask stayed at or below the fill price for at least 1 s. That means the next book update for that coin came at least 1 s later, or did not raise the ask above the fill.
- **Fills:** base fill at the ask; stress fill at ask + 1¢.
- **Scope:** binaries only (ranges and touch markets excluded). All four assets, reported by asset and venue.

**PnL, statistics and pass criteria:** the same as H4, as its own family with k = 2. It needs at least 60 outcomes with entries.

## Amendment 3 (before any evaluation): H4m counterfactual maker, and a program-wide bar

**Check on non-crypto HIP-4 markets (descriptive, 02:25 UTC).** The Fed January 2027 market matches Polymarket to within 0.5¢: hike 0.80 vs 0.80, no change 0.206 vs 0.205. NBA champion prices match to within about 0.5¢, and Super Bowl prices to within about 1.2¢. The `out` deployer mirrors Polymarket, as World does, so these markets are not tested.

**H4m (k = 2, m ∈ {0.01, 0.02}).** This uses live-recorded trades from `trades*.jsonl` only, excluding the backlog snapshot sent on subscribe. A trade counts only if its time is at or after its file's first `open` event.

The idea is a maker quoting at the smile fair ± m, using the same fair-value inputs as H4. Price priority means it would have filled ahead of the existing quote whenever a taker crossed at or beyond its price:
- **Taker buys at p ≥ f + m:** the counterfactual maker sells at f + m. PnL = (f + m) − settle − 0.0014·(f + m).
- **Taker sells at p ≤ f − m:** the counterfactual maker buys at f − m. PnL = settle − (f − m) − 0.0014·settle.

Fills are per share. Each outcome counts as one observation (the mean PnL per share). Pass criteria are the same as H4, and it covers all four assets.

**This test ignores real-world obstacles:**
- queue competition at the same price;
- the latency of re-quoting after perp moves;
- collateral needs;
- the fact that a better quote could attract flow not seen in the record.

So a pass means only that a quoting bot is worth designing, not that it is proven.

**Program-wide bar.** There are 8 variants across H4, H4b, H4c and H4m. Any claim of a real edge needs sign-flip p ≤ 0.05/8 = 0.00625 plus every family-level criterion. A result that passes only its family-level bar (p ≤ 0.025) is reported as "promising, needs more data".

## Amendment 4 (2026-12-17 07:00 UTC): recorder gap

The ws2 and trades2 recorders stopped silently at 02:42 UTC. The process was most likely killed when the session handed over to another AI. They were restarted at 06:59 UTC as `ws3.jsonl` / `trades3.jsonl`, detached in their own sessions, for 40 h.

The rules are unchanged, and the data from 02:42 to 06:59 UTC is simply missing. The evaluation date moves to at least 24 h of recorded data, i.e. no earlier than 2026-12-18 07:00 UTC. All recorded files (ws1–ws3, trades1–3) will be used.
