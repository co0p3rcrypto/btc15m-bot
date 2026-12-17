# Hyperliquid HIP-3 stock perps: overnight vs official open (Idea 1) and cross-dex basis (Idea 2)

Dates: 17–18 Dec 2026. Read-only: public info API, WebSocket and Yahoo. Rules frozen in `PREREG.md` before scoring.

## Coverage
- **Live dexes.** Only xyz (133 listings, $3.46B/24h), io (24, $67M) and para (35, $3.9M). Every asset on flx, vntl, km, cash, hyna and abcd is delisted; mkts keeps only BVIV. All three live dexes use USDC collateral.
- **Idea 1.** 100 xyz US stocks, ETFs and indices (plus io/para duplicates).
  - 1h candles: 26 May – 16 Dec 2026, 143 sessions, 12,953 rows.
  - 15m candles: 26 Oct – 16 Dec, 37 sessions.
  - Yahoo daily (1y) and 5m pre/post-market data (60 days).
  - Funding history for the top 45 xyz names.
  - SNDK and SNXX split dates are dropped by the per-date scale check.
- **Idea 2.** 61 coins, 30 same-scale pairs (15 io–xyz, 14 para–xyz, xyz:ANT–para:ANTH). Three WebSocket recordings:
  - off-hours 02:09–02:42 UTC (design, 0–30 min);
  - off-hours 07:02–09:02 UTC (test);
  - US hours 14:20–16:30 UTC (test, across the 14:30 open).
- **Spreads.** `l2Book` for 140 coins overnight and at 13:55, 14:24, 14:33, 14:50 and 15:10 UTC.

## Oracle and fee facts
- **xyz** ([docs.trade.xyz](https://docs.trade.xyz/llms-full.txt)):
  - Most US stocks get external oracle pricing **24/5, Sun 20:05 – Fri 20:00 ET** (pre-market, regular, post-market and overnight). Internal pricing (EMA of the perp's own book, started from the last external price; time constant 30 min since 30 Apr 2026) applies only Fri 20:00 – Sun 20:05 ET and on holidays.
  - When external pricing resumes, the oracle "reverts to the externally derived price on the next tick". Oracle moves are capped at ±50 bps per update. Discovery bounds are ±1/maxLeverage with 1–2 re-anchors.
  - Regular-hours-only names (DKNG, BX, ZM, EBAY, BB, BOT, SHAZ, NCLD, BIRD, ICE) are internally priced 16:00–09:30 ET.
  - 23/5 names (SOXL, SOXS, KORU, USAR, QNT, PURRDAT) are internal 20:00–21:00 ET. 16/5 names (LYTE, TWST, WULF) are external 04:00–20:00 ET.
  - Indices are priced from index futures 23/5 (Sun 18:00 – Fri 17:00 ET) and from the spot index during the cash session.
  - **So for most names, convergence is not forced at 09:30.** The perp is anchored to external overnight and pre-market prices on weekdays; weekend gaps close at Sun 20:05 ET.
- **io / Entropy** ([oracle doc](https://docs.entropy.io/equity-perp-mechanics/oracle-price.md)):
  - In market hours the oracle is pinned to the primary-venue reference price.
  - Outside hours it is a liquidity-weighted blend of an internal EMA (5-min half-life) and an approved after-hours venue mid, or the last tick; external weight is at least 5%.
  - It switches to the public price "on the first tick" at the open, so convergence at the open is forced.
  - Feeds come from RedStone.
- **para / Paragon:** no official docs found. DefiLlama lists Pyth and Chaos Labs as oracle providers; off-hours behaviour is unknown.
- **Fees** ([HL fees](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees), [xyz fees](https://docs.trade.xyz/llms-full.txt), [Entropy fees](https://docs.entropy.io/equity-perp-mechanics/fees.md)):
  - taker = 0.045% × 2 (HIP-3, deployerFeeScale 1) × 0.1 (growth mode) = **0.009% per side**.
  - Every recorded pair and all Idea 1 names are in growth mode, except MSTR, STRC, BMNR and WULF, which pay 0.09%.
  - 0.09% per side was run as a sensitivity.

## Idea 1: perp pre-open price vs official open
- **Definitions.** M = ln(perp before open / prior close), G = ln(official open / prior close), E = G − M. Index opens use SPY/QQQ because index opening prints are stale.
- **1h design half** (≤ 3 Sep, 71 dates; t clustered by date):
  - Single names: E sd 88 bps, median |E| 44 bps (entry at 09:00 ET).
  - E on M slope +0.010 (t 0.6): no over- or under-reaction. Weekend vs weekday: no difference (−0.2 bps).
  - Index-beta fair value D = M − β·M_SP500: slope +0.02 (t 1.0).
  - **Mean E −14 bps (t −4.9):** the perp is rich to the open. By group: 24/5 names −10, regular-hours-only −33, 23/5 ETFs −50, indices −1.
  - That richness is mostly a persistent premium: shorting everything β-hedged from 09:00 to 10:00 ET makes only +15.6 bps (t 1.6).
  - Post-hoc (after freezing): the 09:00 premium predicts E (slope −1.5, t −4.2), which is the same premium effect.
- **15m dates** (perp at 09:30 ET, descriptive; all 37 dates):
  - Median |E| 12 bps; 24/5 names 10.8 bps, mean −3.6 (t −5.4).
  - Regular-hours-only names: median |E| 34 bps and slight overreaction (slope −0.033, t −6). That is about 13 bps on a 4% move, below their 8–15 bps spreads.
- **Pre-registered:** fade the overnight move on weekdays, β-hedged with the xyz:SP500 perp, enter 09:00 ET, exit 10:00 ET.

| Variant | Half | n | Gross bps | Cost bps | Net bps | Date-clustered t | Net at 1.5× cost | Net at 0.09% fee |
|---|---|---|---|---|---|---|---|---|
| V1a \|M\| ≥ 200 | design | 1061 | +30.0 | 12.6 | +17.4 | 2.06 | +11.1 | −43 |
| V1a | **test** | 1646 | +12.0 | 16.0 | **−4.0** | 0.11 | −12.0 | −66 |
| V1b \|M\| ≥ 100 | **test** | 2707 | +10.4 | 15.9 | **−5.5** | −0.14 | −13.5 | −63 |

- **Both fail.** Re-costing with the open-time spreads makes it worse (−4.8 and −6.2). Spreads widen at the open: xyz median 8.6 bps at 14:33 UTC vs 4.3–4.9 just before.

## Idea 2: cross-dex basis
- **Gaps are persistent premium differences, not fast dislocations.** io and xyz oracles agree within about 2 bps; the gap comes from each perp's premium over its oracle, which funding pays down.
  - Off-hours examples: io:SNDK +9 to +14 bps (sd 1–2), io:EWY +9 to +11, io:NBIS −11, io:NVDA +2 to +6.
  - Fluctuations around each pair's mean have half-lives of 1–20 s. Reversion toward zero takes minutes to hours or does not happen within the window.
  - Off-hours spreads: io:NVDA 1.6 / xyz 0.8 bps; para legs 15–70 bps.
- **Hourly closes** (post-hoc, Aug–Dec): liquid io pairs sit +2 to +5 bps rich on average (NVDA +3.4, sd 6). The 21:00 ET gap does not shrink by 11:00 ET the next day (slope about 0).
- **Pre-registered V2** (from 0–30 min): enter when the executable cross ln(bid_rich/ask_cheap) > 10.8 bps; exit at reverse cross ≤ 0 or 30 min; fee 0.9 bps/side × 4.
  - Design: n 9, +3.1.
  - **Off-hours test:** n 15, net −4.1 bps (t −2.4).
  - **US-hours test:** n 57, net **+8.7 bps**, t 4.5, hit 74%, +6.9 at 1.5× fees. The edge is spread across 21 pairs (pair-clustered t 3.0) and every time bucket (first 10 min +10.3, after 60 min +13.2).
  - Pooled n 72, +6.0 (t 3.6).
  - **Fails as pre-registered:** the off-hours set is negative and the US set has n 57 < 60.
- **Capacity:** top-of-book notional at entry 25/50/75% = $75 / $235 / $1,208. At +8.7 bps that is cents per trade, roughly a few $ per US session.

## Verdict
- **Idea 1: no edge.** On weekdays the xyz oracle is external around the clock, so the pre-open perp already reflects pre-market prices. The open error is about 10 bps median and largely a persistent premium that the open does not remove. The only pass-shaped signal (fading the overnight move) failed out of sample.
- **Idea 2: fails as pre-registered.** One lead remains: US-hours crossing of io/para vs xyz above 10.8 bps. It needs a fresh pre-registration on new US sessions (e.g. 3–5 sessions, n ≥ 60), and even then capacity is tiny ($100–1,000 per signal).
- **Related existing lead:** the persistent io-vs-xyz premium is the same thing the H1 cross-dex funding carry harvests (re-run mid-Jan).
- **No executor recommended.** If the US-hours lead passed, an executor would:
  1. hold WebSocket `bbo` for the pairs;
  2. send simultaneous IOC taker orders on both legs when the cross is > 10.8 bps, sized to the min top-of-book size;
  3. exit with IOC when the reverse cross is ≤ 0 or after 30 min;
  4. guard against legging risk (cancel or flatten if one leg fails) and handle isolated-margin per dex.

## Files
- **Scripts** (`research/ideas/stockperp/`):
  - `hl.py`, `discover.py`, `universe.py`
  - `fetch_hl_hist.py`, `fetch_yahoo.py`, `l2_snapshots.py`, `ws_record.mjs`
  - `idea1_events.py`, `idea1_explore.py`, `idea1_hedged.py`, `idea1_score.py`
  - `idea2_gaps.py`, `idea2_hourly.py`
- **Results:** `PREREG.md`, `RESULTS.md`, `idea1_results*.json`, `idea2_design_gaps.json`, `idea2_test_{offhours2,ushours}.{json,txt}`, `idea2_hourly.json`.
- **Data** (`research/data/stockperp/`): `discovery/`, `candles/{1h,15m}/`, `funding/`, `yahoo/{1d,5m}/`, `ws_*.jsonl` (about 300 MB), `l2_snapshots_*.jsonl`, `idea1_events*.csv`, `universe.json`.
