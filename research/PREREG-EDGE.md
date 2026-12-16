# Edge search pre-registration — 15 Dec 2026

Written and committed before any per-second result was computed. Nothing below may change after results are seen; additions must be labelled as post-hoc.

## Data
- World WXBTC15M YES percentage, 1-second resolution, seconds 0–600 of every window (public `percentage-history`).
- Binance BTCUSDT 1-second klines (close, taker flow), public data.binance.vision.
- Coinbase BTC-USD 1-minute candles for the rebuilt Grade A model.
- Design period: 15 Jun – 14 Sep 2026. Test period: 14 Sep – 14 Dec 2026 (13 weeks each, 8,736 windows each).

## Account and costs (all families)
$23.50 start, $1 stake + 1¢ fee via (World price + 1¢ + extra)/0.97, entry band 15–70¢, at least 5 minutes left (entry second ≤ 600), one entry per window, $1.25 daily limit (one loss), settlement at closedAt + 60 s.
Execution latency L: signals observed at second s are filled at the World price at s + L. Selection uses L = 5 s; L = 2 s is reported for information.

## Hypothesis families
1. **Lead-lag (BTC leads World).** BTC 1 s move over the last k ∈ {5, 10, 20, 30} s ≥ x ∈ {3, 5, 8} bp, World has not moved in that direction over the same k seconds (Δ ≤ 0). Buy BTC's direction. 12 variants.
2. **Delta gap.** Predicted World change = φ(Φ⁻¹(p))·Δln S / (σ√τ), σ = stdev of the previous 30 one-minute Binance log returns, τ = minutes left. Signal when predicted − actual World change over k ∈ {5, 10, 30} s ≥ g ∈ {2, 4, 6} points. Buy the side World under-reacted to. 9 variants.
3. **World overshoot.** World moves ≥ y ∈ {5, 8, 12} points in k ∈ {10, 30} s while BTC moved < 1 bp in that direction. Fade World. 6 variants.
4. **Taker flow.** Binance taker flow over k ∈ {10, 30} s in the top 1% / 5% of absolute values (thresholds from the design period), World not moved in that direction. Buy the flow direction. 4 variants.
5. **Grade A timing.** 6.1 MR ≥15¢ on rebuilt Grade A calls at minutes {1–3}, {4–6}, {7–10}, {1–10}. 4 variants.
6. **Grade A session.** Same control restricted to UTC 00–08, 08–13, 13–21, 21–24, weekdays, weekends. 6 variants.
7. **Grade A volatility.** Same control in the low or high half of 30-minute realised volatility (median from the design period). 2 variants.

Total: 43 variants.

## Selection and pass rule
1. Score every variant on the design period at +1¢ (L = 5 s for families 1–4).
2. Take the 3 variants with the highest weekly t-statistic that are also positive at +1¢. If none, stop: no edge.
3. Score those 3 once on the test period. A variant passes only if, on the test period: weekly t > 2.4 (Bonferroni for 3, one-sided 5%), positive at +1¢, positive without its top 5 wins.
4. A passing variant goes to live paper trading only. No stake increase before live confirmation.

Diagnostic (no trading decision): cross-correlation of future World changes with past BTC changes at 1–60 s lags.

---

# Pre-registration 2 — Kalshi lead signal and thinner World markets (2026-12-15)

Written before any Kalshi-vs-World or thin-market result was computed. Kalshi and Polymarket are used only as read-only public price data; every trade in these tests is on World.

## A. Kalshi KXBTC15M as a lead signal for World WXBTC15M
Data: Kalshi public historical markets (strike, result) and 1-minute candlesticks (yes bid/ask close at each minute end); World 1-second percentages (seconds 0–600); Binance 1 s closes for σ.
Strike adjustment: Kalshi settles on CF Benchmarks with its own strike K_k; World strike K_w. Adjusted Kalshi probability p_adj = Φ(Φ⁻¹(p_k) + ln(K_k/K_w)/(σ√τ)), p_k = Kalshi mid, σ = stdev of the previous 30 one-minute Binance log returns, τ = minutes left. Skip if Kalshi spread > 5¢ or either quote missing.
Account and costs as Pre-registration 1 (L = 5 s; fills at the World price at minute end + 5 s; entry ≤ 600 s).
Families:
1. **Gap.** At minute end m, gap = p_adj − World price. |gap| ≥ g ∈ {3, 5, 8} points → buy World on Kalshi's side. Minutes {1–4}, {5–9}, {1–9}. 9 variants.
2. **Lead-lag.** Change in p_adj over the last minute minus change in World over the same minute ≥ g ∈ {3, 5, 8} points → buy Kalshi's direction. Minutes 2–9. 3 variants.
Total 12 variants. Selection and pass rule exactly as Pre-registration 1 (design 15 Jun – 14 Sep, top 3 by weekly t that are positive at +1¢, single test on 14 Sep – 14 Dec, pass = t > 2.4, positive at +1¢, positive without top 5 wins).
Diagnostic: regression of the next-minute World change on the current Kalshi-minus-World gap.

## B. Thinner World markets
Series: WXETH15M, WXSOL15M, WXXRP15M, WXHYPE15M, WXBTC5M, WXETH5M, WXBTC60M (first available about 1 Aug 2026). To limit requests, windows starting every 45 minutes (every 3rd 15-minute, every 9th 5-minute, every hourly window).
Price: World percentage at 20%, 40% and 60% of the window. Cost: entry = (price + half-spread + 1¢)/0.97, half-spread = median from live order-book snapshots of each series taken before results (recorded in the output).
Design 1 Aug – 22 Oct 2026, test 22 Oct – 14 Dec 2026.
Rule: for each series × checkpoint × 10-point price band (15–25 … 65–70¢, using the side bought) × side (favourite, underdog), net P&L per $1 stake. Candidates: design net > 0 with t > 2 (window-level). The top 3 candidates by design t are tested once; pass = test t > 2.4 and net > 0. Calibration (outcome rate vs price) is reported for every series as a diagnostic.

## C. Limit (maker) orders
Documentation check only: whether World/DFlow offers resting limit orders that would avoid paying the spread.

---

# Pre-registration 3 — Old shadow-eval short-only profiles at real World prices (2026-12-16)

Committed before any result. Source: Spotter-T3/research/shadow-eval.mjs, whose costs were a model proxy (normCDF(ptbZ·0.92) + 0.5¢ + fee), never World quotes.

Profiles, unchanged from shadow-eval: **T1** turbo short-only (minutes 2, 3, 4, 6), **T2** turbo short-only skipping EXPAND, **H1** hyper short-only (minutes 3, 5, 8). Signals from quant-core `createOosReplay(timing,{sideMode:'short'})` exactly as shadow-eval calls it, with the model retrained weekly on the previous 28 days of Coinbase 1m bars (`runWalkForwardTrainOnBars(train,timing,null,{sideMode:'both',biasAlignment:false,minRemMins:5,maxShareCents:70})`). T1S/T2S are excluded: they differ only by $2 stakes. T0 (turbo, both sides) is reported for reference and is not eligible.
Changes from shadow-eval, all toward what live trading would see: World strike and World outcome replace Coinbase open/close; the first gated signal per window is priced at the World 1-second price at minute + 7 s; entry = (World price + 1¢ + extra)/0.97, band 15–70¢, otherwise the window is skipped; $1 stakes, $23.50 start, $1.25 daily limit, settlement at closedAt + 60 s (standard account).
Primary period: 15 Jun – 14 Sep 2026 (13 weeks, never used to build these profiles). Pass, per profile: weekly t > 2.4 (Bonferroni for 3), positive at +1¢, positive without the top 5 wins. 14 Sep – 14 Dec is reported but cannot pass anything (the old system was developed on it).

---

# Pre-registration 4 — Last 5 minutes and the Chainlink 60-second TWAP settlement (2026-12-16)

Committed before any late-window World data was analysed. Motivation: World's rules settle WXBTC15M on the Chainlink BTC/USD 60-second time-weighted average ending at open (strike) and at close. From second 840 part of the settlement value is already fixed, so its uncertainty falls faster than spot-vs-strike pricing implies. Every earlier test stopped at 5 minutes left (second 600), so this region is untested.

Data: World 1-second YES percentage for seconds 600–900 and settlement open/close prices (market metadata ÷ 1e11); Binance BTCUSDT 1-second closes as the Chainlink proxy.
Basis: b = World open ÷ Binance mean close over the 60 s ending at open; Binance prices are multiplied by b.
σ: per-second volatility = stdev of the previous 30 one-minute Binance log returns ÷ √60.
TWAP fair value at second s, strike K:
- s < 840: P = Φ(ln(S_s/K) / (σ·√(900 − s − 40))).
- s ≥ 840: known average A over seconds 841..s (k = s − 840 values), r = 900 − s; mean M = (k·A + r·S_s)/60; P = Φ(ln(M/K) / ((r/60)·σ·√(r/3))).
Account: standard ($1 + 1¢ fee via (World price + 1¢ + extra)/0.97, $23.50 start, $1.25 daily limit, one entry per window, settlement at closedAt + 60 s) except: entry band 15–95¢ and entries allowed up to second 895. Latency L = 5 s (fill at World price at s + 5); L = 10 s reported.
Variants: gap = P − World price at s (signal checked every second). |gap| ≥ g ∈ {3, 5, 8, 12} points → buy the side P favours. Windows: seconds 600–834 (before the closing TWAP) or 840–890 (inside it). 8 variants.
Selection and pass: identical to Pre-registration 1 (design 15 Jun – 14 Sep, top 3 by weekly t at +1¢ that are positive, single test on 14 Sep – 14 Dec; pass = t > 2.4, positive at +1¢, positive without top 5 wins).
Diagnostics (no trading decision): proxy check (Binance-TWAP outcome vs World result; median $ error of open and close), World calibration in the final minute, Brier score World vs TWAP fair value at seconds 660, 780, 860, 880.
Deployment note: a passing variant would need the existing ≥ 5-minutes-left safeguard relaxed, which is the owner's decision; nothing changes in live execution from this test.

---

# Pre-registration 5 — Final-30-second favourite rule on unseen World series (2026-12-16)

**Origin (post hoc, stated plainly):** Pre-registration 4's diagnostic showed WXBTC15M favourites priced 60–90¢ at second 870 winning more often than their price in both periods (e.g. 75¢ → 85%, 65¢ → 75%). That pattern was found by looking, so WXBTC15M cannot test it. It is tested here only on series whose final seconds have not been examined: **WXBTC5M, WXETH5M, WXBTC60M** (all settle on a Chainlink 60-second TWAP), 1 Aug – 14 Dec 2026.

Rule (fixed, no tuning): 30 s before close, if the World favourite's price f is in [0.60, 0.90], buy the favourite at the World price 25 s before close (5 s latency). Entry = (price + 1¢ + extra)/0.97; per $1 stake net = 1/entry − 1 if it wins, else −1.
Sampling: every 3rd 5-minute window (15-minute spacing), every 60-minute window.
Pass, per series: mean net per trade > 0 at +1¢ and day-clustered t > 2.4 (Bonferroni for 3 series). Reported also at +0¢.
Precondition: a live quote check (research/quote-vs-chart.mjs) must show the chart price in the last 60 s is buyable, i.e. the median favourite ask is within 1¢ of the chart price. If it is not, a pass is void because the backtest price could not have been traded.
Deployment note: any pass still needs the ≥ 5-minutes-left safeguard relaxed (owner's decision) and goes to live paper only.

---

# Pre-registration 6 — Opening minute vs the TWAP strike (2026-12-16)

Committed before any opening-minute result. The strike is the Chainlink 60-second TWAP ending at open, so spot can already sit away from it at second 0. All earlier families started at second 60.
Data: World 1-second percentages (seconds 0–600, already cached), World open price (strike) from market metadata, Binance 1-second closes with the basis and σ of Pre-registration 4.
Fair value at second s: P = Φ(ln(S_s/K) / (σ·√(900 − s − 40))).
Variants: |P − World price at s| ≥ g ∈ {3, 5, 8, 12} points, s in 5–30 or 31–59 (checked every second), buy the side P favours at the World price at s + 5. 8 variants.
Account: standard (p61 account, band 15–70¢, $1.25 daily limit). Selection and pass rule identical to Pre-registration 1 (design 15 Jun – 14 Sep, top 3 positive at +1¢ by weekly t, single test on 14 Sep – 14 Dec; pass = t > 2.4, positive at +1¢, positive without top 5 wins).

---

# Pre-registration 7 — Untested World up-or-down series (2026-12-16)

Committed before any outcome or price history of these series was fetched. The only facts used were the series list (`/series`) and the date each series' first market exists.

## A. Established series not yet tested
Series: WXSOL5M, WXXRP5M, WXHYPE5M, WXETH60M, WXSOL60M, WXXRP60M, WXHYPE60M (first markets 8–10 Jul 2026).
Method identical to Pre-registration 2, section B: windows starting every 45 minutes for 5-minute series and every hourly window for 60-minute series; World percentage at 20%, 40% and 60% of the window; entry = (price + half-spread + 1¢)/0.97; half-spread = median of 40 live snapshots per series taken on 16 Dec before results (5¢ if none, flagged); cells = series × checkpoint × 10-point band (15–25 … 65–70¢, side bought) × favourite/underdog, at least 30 trades.
Design: first market – 22 Oct 2026. Test: 22 Oct – 14 Dec 2026. Candidates: design net > 0 with t > 2. The top 3 by design t are tested once. Pass = test t > 2.4 and net > 0. Calibration is reported for every series.

## B. New series (too young for a held-out test)
Series: WXANT5M (first market 8 Dec 2026), WXNVDA5M, WXZEC5M (12 Dec 2026). Every 5-minute window from launch to 16 Dec 2026 00:00 UTC.
Diagnostic only; nothing here can pass. Reported: calibration at the 40% checkpoint, the same cell table as A, and for WXANT5M and WXNVDA5M calibration split into US regular session (14:30–21:00 UTC, Mon–Fri) vs other hours.
Any cell with net > 0 and t > 2 goes on a watch list with a forward test fixed now: the same cell, priced at the World ask recorded by the live quote recorder, over the first 2,000 windows of that series after 17 Dec 2026 00:00 UTC. Pass = t > 2.4 and net > 0.

## C. Quote recorder
From this deploy the live service records World top-of-book (YES/NO bid and ask) for all up-or-down series and each market's settlement, for research only. No result from it is used here except the forward test in B.

---

# Pre-registration 8 — Invented structural strategies (2026-12-16)

Committed before any data for these tests was fetched or analysed. Already checked live and excluded: buying YES and NO together. On 108 live quotes across 18 series, YES ask + NO ask was never below $1, because World runs one book (NO = 1 − YES).

Common rules: entry per leg = (price + half-spread + 1¢)/0.97 per $1 payout, price = World chart percentage. Half-spreads are medians from spreads-live.json taken before results: BTC15M 0.50¢, BTC5M 0.40¢, BTC60M 0.17¢. Window-level net per trade and t-statistic, one trade per window per variant. In each family, candidates are design net > 0 with t > 2; the top 3 by design t are tested once. Pass = test t > 2.4, net > 0, and net still > 0 with 1¢ extra per leg.

## Family 1. Nested-window box (World's version of carry: no direction call)
Windows that end at the same time settle on the same Chainlink 60 s TWAP, but their strikes differ. If the inner strike K_in is above the outer strike K_out, buying outer YES + inner NO pays $1 whatever happens, and $2 if K_out < close < K_in. Mirror case: outer NO + inner YES. Equal strikes are skipped.
- Pair A: 15m window t (outer) and 5m window t+600 (inner). Enter at 5m seconds c ∈ {30, 60, 120, 180}.
- Pair B: 60m window h (outer) and 15m window h+2700 (inner). Enter at 15m seconds c ∈ {60, 180, 300, 480}.
8 variants. Design 8 Jul – 22 Oct 2026, test 22 Oct – 14 Dec 2026.
Extra condition for Pair B: a pass is void unless the live quote recorder shows a median BTC60M spread ≤ 2¢ at that point in the hour, measured over its first 3 days of data.
Diagnostics: average payoff minus the sum of the two mid prices (mispricing before costs), and the count of settlements inconsistent with the nesting.

## Family 2. Volatility shock
WXBTC15M, minutes m ∈ {3, 5, 7}. R = σ of Binance 1 s log returns over the last 120 s ÷ σ over the 30 minutes before that. Filters: R ≥ 2, R ≥ 3, R ≤ 0.5. Side: favourite or underdog by World price at m·60 s. Filled at the World price at m·60 + 5 s, with the side bought in 15–70¢. 18 variants.

## Family 3. Round-number barrier
WXBTC15M, minutes m ∈ {3, 5, 7}. Spot = Binance × basis, where basis = World strike ÷ Binance mean over the 60 s ending at the open. If a multiple of L ∈ {$250, $500, $1000} lies strictly between spot and the World strike, at least $5 from each, buy the side spot is on. Filled at m·60 + 5 s, side bought in 15–70¢. 9 variants.

Families 2 and 3: design 15 Jun – 14 Sep 2026, test 14 Sep – 14 Dec 2026.
