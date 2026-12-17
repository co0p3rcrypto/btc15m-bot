# Funding carry atlas: results (17–18 Dec 2026)

Rules: `PREREG.md`, written before any P&L was computed. Nothing was changed after results were seen. Items marked POST-HOC are diagnostics only.

**Verdict: NO-GO. No strategy passes on its pre-registered primary rule.**
* S1 comes closest. It fails only on doubled costs.
* Two pre-registered variants pass all four criteria in the later half: S1 top-5 and S1 HL–Bybit. They are leads for a new test, not a result. Both are fragile; see below.

## Data coverage
| venue | listings (delisted) | span | listing-months |
|---|---|---|---|
| Hyperliquid main | 235 (56) | 2023-06-13 → 2026-12-16 | 6,231 |
| HIP-3 (S3 universe: US stocks/ETFs) | 150 (23) on xyz, para, io, flx, km, cash | 2025-11-12 → 2026-12-16 | 951 |
| Binance USDT-M | 661 (142) | 2019-09 → 2026-12 | 19,891 |
| Bybit linear USDT | 1,001 (155) | 2020-03 → 2026-12 | 21,051 |
| OKX USDT swaps | 556 | 2026-09-15 → 2026-12-16 (API limit) | 1,555 |

* **HL funding, 2023-06-13 → 2026-04-02.** Taken from the public CDN file that used to back stats.hyperliquid.xyz. That page now redirects to a third party.
* **CDN check.** The CDN matched the official `fundingHistory` API exactly on **1,330 of 1,330 overlap coin-days** (tolerance 1e-9). The API was used from 2026-04-03 onward.
* **Identity checks.** 215 Binance and 216 Bybit mappings were verified with daily closes. 2 mappings were rejected as different assets.
* **Gaps.** 15 delisted HIP-3 listings returned no API history. Daily candles were not fetched for HIP-3, so S3 has no intraweek adverse-move statistic.

## Pre-registered rules (summary)
* **S1:** HL main vs Binance or Bybit. Each Monday, pick the counter-venue with the larger trailing 7-day gap. Enter if the gap is ≥ 20 %/yr; short the higher-funding leg and long the lower. Hold 7 days. Taker round trip on both legs every week (0.19–0.20 %).
* **S2:** Binance spot (listed at the time) plus the highest-funding perp among HL, Binance and Bybit. Enter if trailing 7-day funding is ≥ 15 %/yr. Cost 0.29–0.31 % per week.
* **S3:** HIP-3 US stock/ETF perp short plus the real share. First Monday of each month, enter if trailing 14-day funding is ≥ 20 %/yr. Cost 1.18 % per month. Evaluated monthly.
* **Split:** first half vs second half of each strategy's own history.
* **PASS (later half):** mean > 0, t > 2.4, ≥ 60 % of periods positive, and mean > 0 at doubled costs.
* **Capital:** 3x per perp leg; spot and shares fully funded. Return on capital = 1.5× per-leg return for S1 and 0.75× for S2/S3.

## Results, later half (design half in brackets)
Returns are per active period, per unit of one-leg notional. APR is on capital.

| strategy | mean/period | t | % positive | worst | APR on capital | 2x costs | PASS |
|---|---|---|---|---|---|---|---|
| **S1 primary** (from 2025-03-17, 91 wks, ~27 pairs/wk) | +0.164 % (+0.287) | 4.15 (8.94) | 76 % (86) | −0.88 % | **+12.8 %** (+22.5) | **−0.031 %** | **no** |
| S1 maker variant | +0.289 % | 7.32 | 95 % | −0.76 % | +22.6 % | – | (variant) |
| S1 top-5 (required variant) | +0.558 % | 3.68 | 69 % | −2.84 % | +43.7 % | +0.362 % | all 4 met → lead |
| S1 1-week lag | +0.109 % | 3.01 | 60 % | −0.49 % | +8.5 % | – | – |
| S1 hold-over (secondary) | +0.218 % | 5.44 | 81 % | −0.85 % | +17.0 % | +0.076 % (t 1.9) | – |
| S1 HL–Bybit only (secondary) | +0.206 % | 3.78 | 66 % | −0.90 % | +16.1 % | +0.006 % | all 4 met → lead |
| S1 HL–Binance only | +0.100 % | 2.54 | 71 % | −1.70 % | +7.8 % | −0.090 % | no |
| S1 HL–OKX (6 wks) | +0.184 % | 0.92 | 50 % | – | +14.4 % | – | no (too short) |
| S1 BN–BY (reference) | −0.020 % | −0.46 | 48 % | −5.39 % | −1.6 % | – | no |
| **S2 primary** (from 2023-05-01, 189 wks) | −0.010 % (+0.259) | −0.29 (3.71) | 45 % (56) | −2.41 % | **−0.4 %** (+10.1) | −0.309 % | **no** |
| S2 top-5 | +0.184 % | 3.19 | 64 % | −4.78 % | +7.2 % | −0.079 % | no |
| S2 HL perp only | −0.064 % | −0.44 | 36 % | −6.01 % | −2.5 % | – | no |
| **S3 primary** (6 later months, 2026-06 → 11) | +0.558 %/mo (−0.216) | 1.77 (−0.91) | 83 % (20) | −0.23 % | **+5.0 %** (−1.9) | −0.622 % | **no** |
| S3 hold-over | +0.863 %/mo | 2.63 | 83 % | −0.04 % | +7.8 % | −0.011 % | no |

* **Persistence.** In S1, trailing gaps average 44–47 %/yr but only 18 %/yr is realised the next week in the later half (29 %/yr in the design half). Realised carry flips sign 18 % of the time (10 % in the design half). The edge is decaying.
* **S2 has collapsed.** The design half (2019–23) earned +10 %/yr on capital; the later half is ~0. Realised funding persists (31 %/yr realised from 40 %/yr trailing), but 0.30 % weekly cost and 4/3 capital consume it.
* **S3 history is short.** Only xyz has a year of history: 88 listings from 2025-11-12. para (22) starts 2026-05-21 and io (17) starts 2026-08-19. All 23 listings on flx, km and cash were delisted. Six later months cannot pass t > 2.4.

### Diagnostics that weaken the leads (POST-HOC, descriptive)
* **Dying coins drive the S1 edge.** 413 of 2,437 later S1 positions (17 %) have a leg that is now delisted. They average **+0.42 %/wk net**, against **+0.09 %/wk** for still-live coins.
  * Excluding HL-delisted coins (a pre-registered sensitivity): S1 later = +5.3 %/yr on capital (t 1.9).
  * Top-5 drops from +43.7 % to +17.1 % (t 1.7). Both fail.
* **Adverse moves at 3x.** In 18 % of S1 pair-weeks (14 % in S2) the underlying moved ≥ 30 % against a leg within the week, which is the liquidation zone at 3x without cross-venue top-ups. 27 % / 19 % moved ≥ 25 %. Median 17 %, p95 51 %.

## Basis risk (S1, 549 pair-weeks since 2026-06-01, hourly closes)
* **Hourly gap** |ln(P_short/P_long)|: median **9.8 bp**, p95 **39 bp**, max 24 % (on delisting coins).
* **Basis P&L per pair-week:** mean **+0.026 %**, median +0.016 %, p5 −0.28 %, p95 +0.43 %, worst −4.6 %, best +5.5 %, sd 0.47 %. That sd is about 3× the mean carry.
* **Effect on the subset:** weekly net is +0.261 % without basis (t 2.45) and **+0.207 % with basis** (t 2.10). Basis adds no mean P&L but adds a lot of noise.
* **S3 (HL `premium` = impact price vs oracle, 69 listings):** median 2.8 bp. Mean |premium| is **5.7 bp in US cash hours** and **10.1 bp off-hours**. p1/p99 are −19/+31 bp in cash hours and −49/+60 bp off-hours.

## Capacity (live snapshot 17 Dec; per leg min(1 % of 24 h volume, 2 % of OI))
| | per pair: p10 / median / p90 | deployable per week, last 8 weeks |
|---|---|---|
| S1 | $150 / **$2.0k** / $23k | $8k–$554k (median ~$310k); top-5 sum $7k–$454k |
| S2 (perp leg) | $530 / $4.6k / $27k | $24k–$4.05M; usually $70k–$200k |
| S3 (perp leg) | $180 / **$610** / $10.6k | $22k–$363k per month |

A $10k account fits comfortably in S1 or S2. Any S3 position above a few hundred dollars per name would move the thin HIP-3 books.

## NZ access (official sources)
| venue | NZ residents? | source |
|---|---|---|
| Hyperliquid | **Yes, not restricted.** ToU §1.6 lists only the US, Ontario and sanctioned territories (last updated 15 Jun 2026). | https://app.hyperliquid.xyz/terms (text in the `TermsOfUse-*.js` bundle) |
| trade.xyz (HIP-3 xyz front-end) | **Not named.** §2.2 restricts the US, Canada, UK, sanctioned territories and "certain other jurisdictions" (6 Sep 2026). | https://trade.xyz/terms |
| Bybit | **Yes, not excluded.** The excluded list is US, mainland China, HK, Singapore, Canada, DPRK, Cuba, Iran, Uzbekistan, occupied Ukraine regions, Sudan, Syria (updated 16 Oct 2026). | https://www.bybit.com/en/help-center/article/Service-Restricted-Countries |
| OKX | **Yes, not restricted.** NZ is not in Restricted Locations. Derivatives limits are named only for Australia, Brazil, South Korea and the UK (updated 14 Nov 2026). | https://www.okx.com/help/risk-compliance-disclosure |
| Binance futures | **UNCLEAR.** The official list sits behind a WAF and could not be read. A Binance FAQ mentions NZ only as needing proof of address, which implies NZ onboarding, and says nothing on futures. | https://www.binance.com/en/legal/list-of-prohibited-countries , https://www.binance.com/en/support/faq/detail/863795c36a224bd7aa7d677996328ff9 |
| Kraken (spot) | **Yes, not restricted** (updated 1 Dec 2026). | https://support.kraken.com/articles/360001368823-geographic-restrictions |

## Verdict and the single best candidate
* **Pre-registered verdict: no-go.** No primary passes.
* **Best candidate for a fresh pre-registration: S1 HL vs Bybit.** It needs no Binance, so it is NZ-accessible. Use maker or hold-over execution, restrict to live coins, and take the top-5 by trailing gap.
* **Realistic expectation per $10k of capital.**
  * The later-half live-coin carry is about +0.09 % per pair-week after taker costs: roughly **+5–7 %/yr on capital, about $500–700/yr per $10k**.
  * That is before the noise from 0.47 %/wk basis sd, cross-venue margin transfers, and 3x liquidation events on ~18 % of weeks. It is comparable to holding USDC.
  * The headline top-5 figure (+43.7 %/yr) depends on coins heading to delisting and should not be planned around.

## Files written
* **Rules and results:** `research/ideas/carry/PREREG.md`, `RESULTS.md`, `s3_universe.json`
* **Code:** `snap_ctx.mjs`, `fetch_hl.mjs`, `fetch_venues.mjs`, `fetch_klines.mjs`, `fetch_hl_candles.mjs`, `fetch_basis_px.mjs`, `fetch_bn_oi.mjs`, `build_panel.py`, `lib_carry.py`, `run_weekly.py`, `run_s3.py`, `risk.py`
* **Outputs:** `results_s1.json`, `results_s2.json`, `results_s3.json`, `results_risk.json`, `s1_out.txt`, `s2_out.txt`, `s3_out.txt`, `risk_out.txt`
* **Data:** `research/data/carry/`:
  * `panel.npz`, `panel_listings.json`, `cdn_validation.json`;
  * `rows_s{1,2,3}_primary.json`;
  * raw funding in `hl/`, `hl_api/`, `bn/`, `by/`, `okx/`;
  * prices in `px/`;
  * snapshot in `ctx/`.
* `HOLD.md`, `HOLD-RESULTS.md` and `hold.py` in this folder were written by another agent (a BTC/ETH fixed-hedge study). They are not part of this test.
