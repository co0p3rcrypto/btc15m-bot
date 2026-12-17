# Pre-registration: Independent SOL 15-Minute Strategies (`WXSOL15M`)

**Date:** 2026-12-17  
**Status:** Frozen BEFORE reading any `WXSOL15M` settlement outcomes or downloading `SOLUSDT` 1s history.

## 1. Motivation & Independence
- Earlier BTC15M research (`research/ideas/renewal/FREEZE.md`) is frozen at `frozen.mjs` ($1.95/wk historical, failed multiple-testing correction, unvalidated prospectively).
- `breadth.mjs` (cross-asset breadth from ETH/SOL/XRP/HYPE -> BTC) failed coverage (only 74 valid hours in 19 weeks) because ETH/XRP/HYPE spreads widened above 6¢ after week 2.
- Live and cached spread checks (without reading outcomes) show `WXSOL15M` retained tight two-sided spreads (~2.8–4.0¢ median, 75.6% <= 6¢, 100% >= $10 displayed depth on valid seconds) across Weeks 0–2 and 7–18, making `WXSOL15M` the only liquid 15-minute World market satisfying the >= 5 minutes remaining rule besides `WXBTC15M`.
- `WXSOL15M` outcomes have never been used to design or select `frozen.mjs` or any directional rule.

## 2. Two-Stage Sample Design
- **Period:** 19 complete 7-day blocks ending 2026-12-14 08:00 UTC (`start = 1785744000`, `end = 1797235200`).
- **Stage 1 (Cached 25% Hourly Sample):** Only the `:45` window of each hour (`t = h + 2700`, 3,192 windows) already cached in `research/data/history/WXSOL15M/`.
- **Stage 2 (Untouched 75% Replication Sample):** Only if >= 1 variant passes Stage 1, fetch the uncached `:00`, `:15`, `:30` `WXSOL15M` windows across the same 19 weeks (~9,576 windows) and evaluate ONLY the Stage 1 qualifiers with zero parameter changes.

## 3. Execution & Account Economics (`research/books/ledger.mjs`)
- Starting bankroll: $23.50 CASH; flat $1.00 nominal trade (`RESERVE = $1.01`).
- Worst-case price: `(ask + 0.005 + extra) / 0.97`, required in `[0.15, 0.70]`.
- Daily cap: $5.00 UTC gross daily loss including pending reservations until `settled = max(t + 900, closedAt || 0) + 60`.
- Minimum 5 minutes remaining: fill second `<= t + 600`.
- Depth >= $1.00 at ask; drift cap `<= 3%` from signal ask; synchronized two-sided book (`yes.slotId === no.slotId`, uncrossed).
- Missing quotes are never imputed or retried. All timestamps `s` are usable only after second `s` closes.

## 4. Eight Pre-Registered Variants (Bonferroni alpha = 0.05 / 8 = 0.00625)
1. **`V1_frozen_300`**: Exact `frozen.mjs` rules transferred to `WXSOL15M` using `SOLUSDT` 1s closes (`s_sig = 300`, trigger `305`, fill `315`; primary 3+ crossings outside ±1.5 bp in `[1..300]`, last crossing >= 270, 4¢ discount; breakout `|mid[270]-0.50|<=0.03`, `|mid[300]-0.50|>=0.08`, SOL 15s move `>=-1 bp`, non-widening spread, 2¢ discount). Evaluated at `s_sig+5` (trigger `305`, 5s delay -> `310`, 10s delay -> `315` matched to `frozen.mjs`).
2. **`V2_frozen_300_bp3`**: Same as V1, scaled for SOL volatility: recrossing deadband ±3.0 bp, breakout SOL 15s move veto >= -2.0 bp.
3. **`V3_multi_breakout_2c`**: Breakout rule across `s in {180, 240, 300, 360, 420, 480, 540}` (first qualifying checkpoint per window): `path` valid in `[30..s]` (`count >= floor(0.8*(s-30))`, `maxGap <= 10`), `|mid[s-30]-0.50| <= 0.03`, `|mid[s]-0.50| >= 0.08`, SOL 15s move `[s-10..s+5] >= -2 bp`, spread `[s+5] <= spread[s]`, `ask[s+5] <= ask[s] - 0.02`, entered at `s+5` with `limit = ask[s] - 0.02` (`extra=0` / `+1¢`, `delay=5` at `s+10` and `delay=10` at `s+15` requiring `exec.ask <= limit`).
4. **`V4_multi_recross_4c`**: Recrossing fade across `s in {180, 240, 300, 360, 420, 480, 540}` (first qualifying checkpoint per window): 3+ SOL crossings outside ±3.0 bp of 60s pre-open mean in `[1..s]`, latest crossing in `[s-30..s]`, fade + `4¢` discount (`ask[s+5] <= ask[s] - 0.04`, entered at `s+5` with `exec.ask <= ask[s] - 0.04`).
5. **`V5_btc_lead_sol_disc`**: Cross-asset BTC->SOL lag with 2¢ discount across `s in {180, 240, 300, 360, 420, 480, 540}`: `|ln(BTC(t+s)/BTC(t+s-60))| >= 0.0012`, `WXSOL15M` midpoint at `s` in `[0.42, 0.58]`, `SOL` 15s move `[s-15..s]` in BTC direction `>= -0.0003`, follow BTC direction on `WXSOL15M` only if `ask[s+5] <= ask[s] - 0.02` and `exec.ask <= ask[s] - 0.02`.
6. **`V6_btc_lead_sol_mkt`**: Same entry condition as V5, immediate `intent(book, s, side)` at `s+5` / `s+10` without requiring a 2¢ discount.
7. **`V7_sol_fv_gap_5c`**: Stale-quote fair value across `s in {180, 240, 300, 360, 420, 480, 540}`: `K_est = mean(SOL[t-60..t-1])`, `sigma_1m = SD` of 30 non-overlapping 1m SOL returns ending at `t+s`, `z = ln(SOL(t+s)/K_est) / (sigma_1m * sqrt((900-s)/60))`, `p_yes = Phi(z)`. Require `WXSOL15M` `spread <= 0.06` at `s`, and `edge = fair(side) - worst(ask, 0.01) >= 0.05`. Immediate `intent(book, s, side)`.
8. **`V8_sol_fv_gap_8c`**: Same as V7 with `edge >= 0.08`.

## 5. Pass Criteria
- **Stage 1 (25% sample) advance to Stage 2:** `trades >= 15` (`trades >= 10` for `s=300` variants V1/V2), `base.mean > 0`, `stress.mean (+1¢) > 0`, `slow.mean (10s) > 0`, `base.ex5 > 0`, `blocks.funding === 0`.
- **Stage 2 (untouched 75% sample) validation pass:** `trades >= 45`, `base.mean > 0`, `stress.mean > 0`, `slow.mean > 0`, `ex5 > 0`, `stress.t > 2.0`, `stress.signP <= 0.00625`, `blocks.funding === 0`.
- Any passing variant will also be tested in a combined `$23.50` bankroll replay alongside `WXBTC15M` `frozen-log.json`, and return correlation will be reported.

## Result (2026-12-17, Stage 2, untouched 75%)

V3_multi_breakout_2c **failed** replication:
- 45 trades, 20 wins (44.4%);
- base −$0.60/wk, stress −$0.64/wk;
- stress t = −2.29, sign-flip p = 0.99;
- drawdown $13.58.

Over the full 19 weeks it made 63 trades for −$7.65 net, and its weekly correlation with the frozen BTC rule was −0.27. The Stage 1 pass (18 trades) was noise. No SOL 15-minute rule survives. See `stage2-output.txt`.
