# Stock perps on Hyperliquid HIP-3: pre-registration (17 Dec 2026)

Read-only research. Public info API and WebSocket plus Yahoo chart API only. No accounts, signing or trading.

## Shared facts fixed before any test data were scored

**Live dexes (perpDexs/meta, 17 Dec 2026 02:05 UTC).** Only xyz (133 listings, $3.46B per 24 h), io (24, $67M) and para (35, $3.9M) have live markets. Every asset on flx, vntl, km, cash, hyna and abcd is `isDelisted`. mkts has only BVIV live. All three live dexes use USDC collateral (token 0).

**Taker fee.** Hyperliquid fees page formula:
- taker = 0.045% × (deployerFeeScale ≥ 1 ? 2·scale : 1 + scale) × (growthMode ? 0.1 : 1).
- All 61 recorded Idea 2 coins, and every Idea 1 coin except MSTR, STRC, BMNR and WULF, are in growth mode with scale 1.0. That gives **0.009% (0.9 bps) per side**.
- The four non-growth names pay 0.09% (9 bps) per side.
- trade.xyz's fee page states the same figures: base tier 0.0090% taker in growth mode, 0.090% standard.
- Sensitivity is also reported at your default of 0.09% per side for every coin.

**Inference.** Opening errors are strongly correlated across stocks on the same morning, so Idea 1 t-stats are **clustered by date**. A trade-level t is also reported. Pass requires the clustered t.

## Idea 1: pre-open perp price vs official open

**Protocol (fixed before exploration).**
- Event table: `idea1_events.py`. One row per (perp, US session date).
- 1h dataset (Hyperliquid 1h candles, 22 May to 16 Dec 2026):
  - entry = close of the last hourly bar fully before the open (09:00 ET);
  - exit = close of the 09:00–10:00 ET bar (open + 30 min).
- 15m dataset (about 26 Oct to 16 Dec):
  - entry = close of the 09:15–09:30 ET bar;
  - exit = 09:45 ET (or 10:00 ET).
- Each dataset is split at its median date. Exploration uses the first half only.
- Staging:
  1. Explore the 1h first half and freeze the 1h variants here.
  2. Only then explore the 15m first half, whose dates fall in the 1h test half.
  3. Freeze any 15m variant before its second half is scored.
- At most 3 variants in total.
- Costs per trade = 2 × taker fee + one full bid-ask spread (half at entry, half at exit). The spread is the median `l2Book` spread for the coin (`l2_snapshots.py`).
- Pass: n ≥ 60 trades, mean net > 0, date-clustered t > 2.4, and mean net > 0 at 1.5× costs.

*(Variants are added below before scoring.)*

## Idea 2: cross-dex basis mean reversion

**Protocol (fixed before exploration).**
- Recorder `ws_record.mjs`: public WebSocket, no REST. Streams `bbo` on every change, `trades`, `activeAssetCtx` and `l2Book` summaries every 5 s for 61 coins (30 same-scale cross-dex pairs).
- Off-hours recording starts 17 Dec 02:08:56 UTC (21:08 ET, overnight session) and runs 120 min.
- Design window: minutes 0–30. Test window: minutes 30–120.
- A second, US-hours recording (14:20–16:30 UTC, across the 14:30 open) runs later as an extra test set under the same frozen rule.
- Simulation (`idea2_gaps.py`):
  - one position per pair, on a 1-second grid of forward-filled `bbo`;
  - entry sells the rich leg at its bid and buys the cheap leg at its ask;
  - exit buys back at the ask and sells at the bid;
  - net = entry edge − exit cost − 4 × 0.9 bps, plus funding if an hour boundary is crossed.
- Pass (same bar as Idea 1): n ≥ 60, mean net > 0, t > 2.4, positive at 1.5× fees.

*(Rule added below after the design window, before the test window is examined.)*

### Idea 2 rule V2 — frozen 17 Dec 2026 ~07:05 UTC from design window 0–30 min only

**Design results** (`idea2_design_gaps.json`; fee 0.9 bps per side):
- level cross at > 3.6 bps, exit at gap ≤ 0 or 900 s: n 42, −3.5 bps;
- at > 7.2: n 27, −2.0;
- **at > 10.8, max hold 1800 s: n 9, +3.1 (t 1.0)**;
- deviation-from-trailing-5-min-basis rules (θ 2–8, with or without a spread filter): all negative (−0.1 to −32 bps).

Gaps are persistent premium differences, not fast dislocations. Example offsets: io:SNDK +13.8 bps, io:NBIS −11.0, io:EWY +9.3. The two dexes' oracles agree within about 2 bps.

**V2 (only variant):**
- All recorded same-scale pairs.
- Enter when the executable cross ln(bid_rich/ask_cheap) > **10.8 bps** (3× the 4-leg fee): sell rich at bid, buy cheap at ask.
- Exit when the reverse cross ln(ask_rich/bid_cheap) ≤ 0, after **1800 s**, or at the end of the window.
- One position per pair. Fee 0.9 bps per side.
- Command: `idea2_gaps.py <file> <from> <to> --sim 10.8 0 1800 0.9`.

**Test sets:**
1. The first recording died at minute 33 (machine pause), so the test set is a **new 120-min off-hours recording started after this entry** (`ws_offhours2_20261217.jsonl`, whole file).
2. The US-hours recording `ws_ushours_20261217.jsonl` (14:20–16:30 UTC), whole file, if it completes.

Pass: n ≥ 60, mean net > 0, t > 2.4, mean net > 0 at 1.5× fees (`mean_net_1.5x_bps`).

### Idea 1 variants — frozen 17 Dec 2026 ~07:20 UTC after exploring 1h dates ≤ 2026-09-03 only (no 15m data or later dates seen)

**Design findings** (`idea1_explore.py h`, `idea1_hedged.py design`; single names, 71 dates, 4224 rows):
- E on M slope +0.010 (t 0.56). Neither over- nor under-reaction. The weekend split shows nothing (E~weekend −0.2 bps).
- Index-beta fair value D = M − β·M_sp: slope +0.02 (t 1.0).
- Mean E is −14.4 bps (t −4.9). The perp is rich vs the open. By group: G1 −9.9, G2 regular-hours-only −32.9, G3 23/5 ETFs −49.6. Indices −0.8. But shorting all names hedged earns +15.6 (t 1.64 only), so the premium mostly persists after the open.
- Fading the overnight move (perp return 09:00→10:00 ET, β-hedged with xyz:SP500):
  - weekday |M| ≥ 200 bps: +30.0 bps, t 2.75 (n 1061);
  - weekday |M| ≥ 100: +28.4, t 2.46;
  - the same on weekend gaps is negative (−30, 15 dates).
  - The weekday filter is chosen from the data.

**Rule V1** (common):
- xyz single names and ETFs, excluding SP500/XYZ100.
- Session date with < 3 calendar days since the previous session.
- At 09:00 ET (close of the last 1h bar before the open), with M = ln(P_0900/C_prev):
  - take a perp position of −sign(M) × 1;
  - hedge with +sign(M) × β of xyz:SP500 (β = design-half daily beta vs SPY, clipped to [−1, 5]).
- Exit both at 10:00 ET (close of the 09:00–10:00 bar).
- Return Rh = −sign(M)·(R − β·R_sp).
- Cost: stock leg = 2 × fee (0.9 bps; 9 bps for MSTR/STRC/BMNR/WULF) + median `l2Book` spread (off-hours snapshot 17 Dec 02:24 UTC, `l2_snapshots_offhours.jsonl`). Hedge leg = |β| × (2 × 0.9 + SP500 spread).

**Variants:**
- **V1a:** |M| ≥ 200 bps.
- **V1b:** |M| ≥ 100 bps.

**Test:** dates > 2026-09-03 in the 1h dataset. Pass as above (clustered by date). A sensitivity at 0.09% per side on all legs is also reported.
The third variant slot is left unused (15m data is examined descriptively only).

## Results (scored 17–18 Dec 2026; see RESULTS.md)
- **V1a: FAIL.** Test (57 dates) n 1646, net −4.0 bps, date t 0.1.
- **V1b: FAIL.** Test n 2707, net −5.5 bps, date t −0.1.
- **V2: FAIL as pre-registered.**
  - Off-hours test: n 15, −4.1 bps.
  - US-hours test: n 57 (< 60), +8.7 bps, t 4.5, +6.9 at 1.5× fees.
  - This is a lead for a new pre-registration only.
