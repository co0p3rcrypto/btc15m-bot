# Delta-neutral funding carry: pre-registration (17 Dec 2026)

Written before any strategy P&L, carry statistic or funding-gap distribution was computed. Before writing it I had seen only:
* data availability (instrument lists, listing dates, row counts);
* the live funding snapshot that motivated the study;
* the existing HL-vs-Binance 90-day majors stats in `research/ideas/vest/NOTES.md`.

The HL cross-dex test in `research/ideas/hip3/` is not repeated here.

Anything changed after results are seen will be marked **POST-HOC** in RESULTS.md.

## 0. Data and normalisation
* **Funding sources.** All public and read-only.
  * HL main perps:
    * Daily sums of hourly `fundingRate` from 2023-06-13 to 2026-04-02 come from the public CDN file that backed stats.hyperliquid.xyz (`d2v1fiwobg9w6.cloudfront.net/funding_rate`, `sum_funding = 365 × daily sum`).
    * From 2026-04-03 onward the source is the official `fundingHistory` API (hourly).
    * The CDN zero-fills a coin after it is delisted. A trailing run of exact-zero days is treated as "not listed".
  * HIP-3 listings: `fundingHistory` API from listing.
  * Binance USDT-M perps: `/fapi/v1/fundingRate`, including SETTLING (delisted) symbols, plus symbols probed by name.
  * Bybit linear USDT perps: `/v5/market/funding/history`, including delisted symbols found by probing names.
  * OKX USDT swaps: `funding-rate-history` (`realizedRate`), about 3 months only.
* **CDN validation (pre-registered).**
  * For 2026-03-27 to 2026-04-02 the CDN daily sums are compared with API daily sums for every coin.
  * If ≥ 99 % of coin-days agree within 1e-9, the CDN is used as above. Otherwise only API data is used and the history is shortened. 15 coin-days already matched exactly (ratio 365.0000) during the availability check.
* **Normalisation.** Every venue has settlements (t, r), where r is the fraction of notional paid by longs to shorts at time t.
  * Each settlement is assigned to the UTC day of its timestamp. Daily funding F(d) = Σ r.
  * Week w = the 7 UTC days starting Monday 00:00. W(w) = Σ F(d) over the week.
  * Annualised = W × 365/7.
  * Summing settlements inside a fixed window handles 1 h, 2 h, 4 h, 8 h and changing intervals without any rescaling.
* **Timing.** Decision at Monday 00:00 UTC, using only settlements stamped < Monday 00:00. The position is opened in the minutes before Monday 00:00 and closed in the minutes before the next Monday 00:00. It therefore earns exactly the settlements stamped inside week w.
* **Activity.**
  * A listing is active on day d if it has ≥ 1 settlement that day. For the HL CDN this means a non-zero daily sum. For Binance SETTLING symbols the day must also be before `deliveryDate`. For Binance symbols found by probing, the day must be before the date their settlement mark price freezes.
  * A pair or position is **eligible** at Monday M if every leg is active on all 8 days [M−8d, M−1d]: the trailing week plus one buffer day, so the trailing week contains no partial listing day.
  * If a leg stops being active during the holding period, the position stops accruing on that day ("truncated"). Costs are still charged in full.
* **Asset identity.**
  * Base names are normalised (HL `k` prefix = ×1000; Binance and Bybit `1000`/`10000`/`1000000`/`1M` prefixes; Bybit `…1000` suffix).
  * A mapping (venue, symbol) → base is accepted if the median ratio of per-unit daily closes against the HL listing over the overlapping days is within [0.95, 1.05]. Daily candles are used: HL `candleSnapshot` 1d, Binance and Bybit 1d klines.
  * If no overlapping prices exist, the live snapshot mark is used. If that is also unavailable, the pair is marked "unverified". Unverified pairs are kept in the primary test and dropped in a sensitivity run.
  * If a venue has two symbols for one base, the one with the longer overlap with HL is used.
* **Last usable week:** the week starting 2026-12-07, the last complete week before 17 Dec 2026.

## 1. Costs (fraction of one leg's notional, per side)
| | taker | maker variant |
|---|---|---|
| HL main perp | 0.045 % | 0.015 % |
| Binance USDT-M | 0.05 % | 0.02 % |
| Bybit linear | 0.055 % | 0.02 % |
| OKX swap | 0.05 % | 0.02 % |
| HIP-3 perp (base + 100 % deployer share) | 0.09 % | 0.03 % |
| spot (any venue) | 0.10 % | 0.10 % |
| NZ broker + FX (shares) | 0.50 % | 0.50 % |

In every **primary** rule, a full round trip on both legs is charged for every holding period: S1 and S2 per week, S3 per month. This holds even when the same position is held again in the next period (conservative, as in the hip3 test). A "hold-over" variant charges costs only when a position actually opens or closes. It is secondary.

## 2. S1: cross-venue perp–perp carry
* **Universe.** Bases with an HL main perp and a Binance or Bybit USDT perp, including delisted listings.
* **Rule.**
  * Each Monday M, for each base, consider the HL–Binance and HL–Bybit pairs that are eligible.
  * Trailing carry D = W_HL(w−1) − W_X(w−1). Take the counter-venue X with the largest |D|: one pair per base per week.
  * Enter if |D| × 365/7 ≥ 20 %/yr. Short the venue with the higher trailing funding and long the other, at equal notional.
  * Realised gross g = sign(D) × (W_HL(w) − W_X(w)). Net = g − 2 × (fee_HL + fee_X): HL–BN 0.19 %, HL–BY 0.20 %.
* **Portfolio.** Equal notional per entered pair. The weekly return R_w is the mean net of that week's pairs, per unit of one-leg notional. Weeks with no entry are idle (R_w = 0, not counted as active).
* **Required variants (reported):**
  * (a) maker costs;
  * (b) doubled taker costs (stress);
  * (c) 1-week entry lag: signal from week w−1 applied to realised week w+1 (stress);
  * (d) **top-5**: the 5 bases with the largest qualifying trailing carry, 1/5 of capital each, so idle slots earn 0.
* **Secondary (reported, cannot rescue a failed primary):**
  * (e) hold-over costs;
  * (f) per-venue sub-universes HL–BN only and HL–BY only;
  * (g) HL–OKX (last ~3 months only);
  * (h) BN–BY pairs, for comparison;
  * (i) unverified pairs removed;
  * (j) pairs whose HL listing is now delisted removed.
* **Capital at 3x per perp leg:** 2/3 of one-leg notional per pair.
  * Return on gross notional = R/2.
  * Return on capital = 1.5 R.

## 3. S2: spot–perp cash-and-carry
* **Universe.** Bases with a perp on HL, Binance or Bybit, and a Binance spot USDT pair that is listed at the time. Binance spot listing windows come from the first and last daily klines (TRADING and BREAK symbols). This avoids look-ahead in the spot universe.
* **Rule.**
  * Each Monday, for each base, take the eligible perp venue with the highest trailing weekly funding.
  * Enter if it is ≥ 15 %/yr: long spot plus short that perp, equal notional.
  * Realised gross = W_V(w), funding received by the short.
  * Net = gross − 2 × (0.10 % + fee_V): HL 0.29 %, BN 0.30 %, BY 0.31 %.
* **Variants:** maker, doubled costs, 1-week lag and top-5 (same definitions as S1).
* **Secondary:**
  * hold-over;
  * per perp venue;
  * OKX perps (3 months);
  * "wide spot" universe, which adds HL spot (HYPE, PURR and Unit `U*` tokens), Kraken and Coinbase. Those listings are current only, so this one has look-ahead.
* **Capital:** spot fully funded plus perp margin 1/3 = 4/3 notional.
  * Return on gross = R/2.
  * Return on capital = 0.75 R.

## 4. S3: HIP-3 stock-perp carry (short perp, long real share via NZ broker)
* **Universe.** HIP-3 listings on any dex (live or delisted) whose ticker is in `s3_universe.json`. That file holds 85 US stocks/ADRs and 20 US ETFs, fixed before any HIP-3 history was read.
* **Rebalance dates.** First Monday 00:00 UTC of each month. The trade is executed at that day's US cash open; funding is counted from Monday 00:00. The gap is under 1 % of a month and is ignored.
* **Rule.**
  * For each underlying, take the eligible listing with the highest trailing 14-day funding. Eligibility here means active on all of the 15 days before R.
  * Enter if the trailing 14-day funding × 365/14 ≥ 20 %/yr.
  * Realised gross = Σ F(d) over [R, next R). Net = gross − 2 × (0.50 % + 0.09 %) = gross − 1.18 %.
* **Unit of evaluation: the month** (the holding period). The pass criteria below are applied to monthly portfolio returns: "weeks" are read as months for S3. Weekly funding marks are reported as a secondary.
* **Variants:**
  * maker perp leg (1.06 %);
  * doubled costs (2.36 %);
  * 1-week lag (realised window [R+7d, next R+7d));
  * secondary hold-over.
* **Capital:** stock fully funded plus perp margin 1/3 = 4/3 notional.
* **Reported:** history length per dex, honestly; many listings are new.

## 5. Statistics and split
* **Period series.** R_t is the portfolio net return per active period (week for S1 and S2, month for S3).
* **Metrics:**
  * mean;
  * t = mean / (sd/√n) over active periods. Each period is one cluster, so this is the week-clustered t;
  * share of active periods with R_t > 0;
  * worst period;
  * number of positions;
  * flip rate = share of positions whose realised gross carry has the opposite sign to the trailing carry;
  * annualised net return on gross notional and on capital, both per active period and in calendar time (idle periods = 0).
* **Design/later split, per strategy.**
  * The available history is the run of Mondays (or rebalance dates) from the first with ≥ 1 eligible candidate to the last with a complete holding period.
  * The first ⌊n/2⌋ dates are the design half and the rest the later half.
  * No parameter is tuned on the design half. All parameters are fixed above.
* **PASS (per strategy, primary rule, later half):**
  1. mean net R_t > 0;
  2. clustered t > 2.4;
  3. ≥ 60 % of active periods positive;
  4. mean net R_t at doubled costs > 0.

  All four are required. Variants are reported with the same metrics. A variant that passes when the primary fails is only a lead for a new pre-registered test.

## 6. Risk, basis and capacity (descriptive, not part of PASS)
* **Basis.**
  * Applies to S1 pair-weeks inside the window where HL hourly candles exist (most recent 5000 h).
  * gap_t = ln(P_short/P_long), using per-unit hourly closes from HL `candleSnapshot` and Binance/Bybit 1h klines.
  * Report the distribution of |gap| (hourly) and of the basis P&L −(gap_exit − gap_entry) per pair-week: mean, median, p5, p95, worst. Also report net including basis P&L on that subset.
  * S3 basis is reported from the HL `premium` field (impact price vs oracle), split into US cash hours and off-hours.
* **Liquidation risk at 3x.** Share of pair-weeks where the underlying moved ≥ 25 % and ≥ 30 % against either leg intraweek (daily high/low). At 3x isolated, that is roughly the margin-call and liquidation zone without a cross-venue top-up.
* **Capacity.**
  * Uses the live snapshot of 17 Dec 2026, so it reflects current conditions, not history.
  * Per leg: min(1 % of 24 h notional volume, 2 % of open-interest notional). Per pair: the min over legs.
  * Reported for the pairs that qualified in the last 8 weeks, plus the total that could be deployed per week.

## 7. Verdict rule
* The best strategy is the one that passes with the highest later-half calendar-time return on capital.
* Its realistic return per $10k of capital is reported as that number, minus any negative mean basis P&L, and capped by capacity.
* If nothing passes, the verdict is "no-go", whatever the variants show.
