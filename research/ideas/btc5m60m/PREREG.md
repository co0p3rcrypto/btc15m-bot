# Pre-registration: Independent Standalone `WXBTC5M` & `WXBTC60M` Microstructure

**Date:** 2026-12-17  
**Status:** Frozen BEFORE reading any `WXBTC5M` or `WXBTC60M` settlement outcomes in this script.

## 1. Scope & Gate Disclosure
- **`WXBTC60M`** (3,816 cached windows, `s in [2760..3240]`, leaving `360..840s`): satisfies ALL operating rules including `>= 5 minutes remaining`. Note that `WXBTC60M` shares its closing TWAP with the final `WXBTC15M` of the hour, though its strike was set 45 minutes earlier.
- **`WXBTC5M`** (14,750 cached windows, `s in [60..210]`, leaving `90..240s`): **declared exception** to the `>= 5 minutes remaining` rule because the total contract life is 300 seconds (same exception used in `SHARED.md` and `BOUND.md`). Tested separately and never merged without explicit user approval of 5-minute exposure.

## 2. Periods & Economics (`research/books/ledger.mjs`)
- **Design period (`< SPLIT`):** 9 weeks for `WXBTC5M` (`1783929600` to `1789372800`? Exact `ledger.mjs` 9-week block `SPLIT - 9*WEEK` = `1783931400` to `1789374600`); 9 weeks for `WXBTC60M` (`SPLIT - 9*WEEK` to `SPLIT`).
- **Validation period (`>= SPLIT`):** 13 weeks `SPLIT` (`1789374600`) to `END` (`1797237000`). Note BTC outcome history has informed prior BTC15M research, so `>= SPLIT` is a chronological validation set; any qualifier requires prospective paper tracking.
- **Economics:** `$23.50` start, `$1` stake (`RESERVE = $1.01`), `worst = (ask + 0.005 + extra)/0.97` in `[0.15, 0.70]`, `$5` daily gross cap, `3%` drift cap, `>= $1` displayed depth, synchronized uncrossed book.
- Wait: for `WXBTC5M`, `settled = t + 360` (close + 60s), `filledAt <= t + 295` (since market closes at `t + 300`). Since `replay()` in `ledger.mjs` enforces `filledAt <= t + 600` and `settled >= t + 960`, `WXBTC5M` replay enforces `filledAt <= t + 295` and `settled = t + 360` explicitly via a clean wrapper matching `ledger.mjs` byte-for-byte except the 300s contract length!

## 3. Variants (10 total: 4 on `WXBTC60M`, 6 on `WXBTC5M`; Bonferroni alpha = 0.005)
### `WXBTC60M` (Grid: `s in {2760, 2820, 2880, 2940, 3000, 3060, 3120, 3180, 3240}`, first qualifying per window):
1. **`H60_breakout_2c`**: `path` valid in `[2700..s]` (`>=80%`, `maxGap<=10`), `|mid[s-30]-0.50|<=0.03`, `|mid[s]-0.50|>=0.08`, BTC 15s move `[s-10..s+5] >= -1 bp`, spread non-widening, `2¢` discount at `s+5` and execution (`s+10`/`s+15`).
2. **`H60_recross_4c`**: `K_est = mean(BTC[t-60..t-1])`, 3+ crossings outside `±1.5 bp` during `[s-300..s]` with latest in `[s-30..s]`, fade + `4¢` discount at `s+5` and execution.
3. **`H60_fv_gap_5c`**: `K_est = mean(BTC[t-60..t-1])`, `sigma_1m` = 30m 1m SD ending `t+s`, `z = ln(BTC(t+s)/K_est)/(sigma_1m * sqrt((3600-s)/60))`, `spread <= 0.06`, `edge = fair - worst(ask, 0.01) >= 0.05`, immediate 5s/10s fill.
4. **`H60_fv_gap_8c`**: Same as `H60_fv_gap_5c` with `edge >= 0.08`.

### `WXBTC5M` (Grid: `s in {60, 90, 120, 150, 180, 210}`, first qualifying per window):
5. **`M5_breakout_2c`**: `path` valid in `[0..s]` (`>=80%`, `maxGap<=10`), `|mid[s-30]-0.50|<=0.03`, `|mid[s]-0.50|>=0.08`, BTC 15s move `[s-10..s+5] >= -1 bp`, spread non-widening, `2¢` discount at `s+5` and execution (`s+10`/`s+15`).
6. **`M5_breakout_1c`**: Same as `M5_breakout_2c` with `1¢` discount.
7. **`M5_recross_4c`**: `K_est = mean(BTC[t-60..t-1])`, 3+ crossings outside `±1.5 bp` in `[1..s]`, latest in `[s-30..s]`, fade + `4¢` discount at `s+5` and execution.
8. **`M5_recross_2c`**: Same as `M5_recross_4c` with `2¢` discount.
9. **`M5_fv_gap_4c`**: `K_est = mean(BTC[t-60..t-1])`, `sigma_1m` = 30m 1m SD ending `t+s`, `z = ln(BTC(t+s)/K_est)/(sigma_1m * sqrt((300-s)/60))`, `spread <= 0.04`, `edge = fair - worst(ask, 0.01) >= 0.04`, immediate 5s/10s fill.
10. **`M5_spot_lag_mom`**: `|ln(BTC(t+s)/BTC(t+s-15))| >= 0.0008`, `mid[s]` in `[0.42, 0.58]`, `spread <= 0.04`, follow BTC direction, immediate 5s/10s fill.

## 4. Pass Gates
- **Design (`< SPLIT`):** `trades >= 40`, `base.mean > 0`, `stress.mean > 0`, `base.ex5 > 0`.
- **Validation (`>= SPLIT`, 13 weeks):** `trades >= 60`, `base.mean > 0`, `stress.mean > 0`, `slow.mean > 0`, `base.ex5 > 0`, `stress.t > 2.4`, `stress.signP <= 0.005`, `blocks.funding === 0`.
