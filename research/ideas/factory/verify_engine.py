#!/usr/bin/env python3
"""Independent re-implementation (plain Python loops, no fflib position/P&L code) of
three strategies, compared with the vectorised engine on IS and VAL Sharpe.
Reads data with the same hard cutoff as screen.py (no holdout bars).
Run: python3 -I -B verify_engine.py"""
import os
import sys
import math

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np  # noqa: E402
import fflib as F  # noqa: E402

C = 0.00065


def pstd(xs):
    m = sum(xs) / len(xs)
    return math.sqrt(sum((x - m) ** 2 for x in xs) / len(xs))


def naive_sharpes(d, pos):
    om, c, f = d["open_ms"], d["close"].tolist(), d["funding"].tolist()
    i_is, i_val, i_end = F.idx_of(om, F.IS_START), F.idx_of(om, F.VAL_START), len(om)
    days = {}
    for t in range(i_is, i_end):
        pnl = pos[t - 1] * (c[t] / c[t - 1] - 1 - f[t]) - C * abs(pos[t] - pos[t - 1])
        days.setdefault((t - i_is) // 24, 0.0)
        days[(t - i_is) // 24] += pnl
    v = [days[k] for k in sorted(days)]
    n_is = (i_val - i_is) // 24

    def sh(x):
        m = sum(x) / len(x)
        s = math.sqrt(sum((y - m) ** 2 for y in x) / (len(x) - 1))
        return m / s * math.sqrt(365)
    return sh(v[:n_is]), sh(v[n_is:])


def vol_regime(lc, t):
    lr = [lc[k] - lc[k - 1] for k in range(t - 719, t + 1)]
    return pstd(lr[-24:]) > pstd(lr)


def naive_tsmom_long_hold(d, n, th, H, side):
    lc = np.log(d["close"]).tolist()
    T = len(lc)
    pos = [0] * T
    last_ev, last_side = -10 ** 9, 0
    for t in range(T):
        if t >= 720:
            lr = [lc[k] - lc[k - 1] for k in range(t - 719, t + 1)]
            s = pstd(lr)
            z = (lc[t] - lc[t - n]) / (s * math.sqrt(n)) if t >= n and s > 0 else float("nan")
            evl = z > th
            evs = z < -th
            ev = (1 if evl else 0) - (1 if evs else 0)
            if side == "L":
                ev = 1 if evl else 0
            if ev != 0:
                last_ev, last_side = t, ev
            p = last_side if (t - last_ev) < H else 0
            if p != 0 and not (pstd(lr[-24:]) > s):
                p = 0
            pos[t] = p
    return pos


def naive_weekend_long(d):
    om = d["open_ms"].tolist()
    pos = []
    for t in range(len(om)):
        nxt = om[t] + F.HOUR_MS
        dow = ((nxt // F.DAY_MS) + 3) % 7
        pos.append(1 if dow >= 5 else 0)
    return pos


def engine_sharpes(d, cfg):
    ind = F.indicators(d)
    pos = F.build_position(ind, cfg)
    om = d["open_ms"]
    i_is, i_val, i_end = F.idx_of(om, F.IS_START), F.idx_of(om, F.VAL_START), len(om)
    dg, dt = F.daily_window(pos, ind["rmf"], i_is, i_end)
    net = dg - C * dt
    n_is = (i_val - i_is) // 24
    return float(F.ann_sharpe(net[:n_is])), float(F.ann_sharpe(net[n_is:])), pos


def main():
    checks = [
        (("SOLUSDT", "tsmom", (720, 0.0), "L", 24, "hi"), lambda d: naive_tsmom_long_hold(d, 720, 0.0, 24, "L")),
        (("ADAUSDT", "tsmom", (720, 1.0), "LS", 12, "hi"), lambda d: naive_tsmom_long_hold(d, 720, 1.0, 12, "LS")),
        (("BTCUSDT", "cal_weekend", (), "L", "rule", "none"), naive_weekend_long),
    ]
    for cfg, naive in checks:
        d = F.load(cfg[0], F.HOLD_START)
        e_is, e_val, epos = engine_sharpes(d, cfg)
        npos = naive(d)
        n_is, n_val = naive_sharpes(d, npos)
        mism = int(np.sum(np.array(npos, dtype=np.int8)[720:] != epos[720:]))
        print(f"{F.cfg_id(cfg):<45} engine IS {e_is:+.4f} VAL {e_val:+.4f} | naive IS {n_is:+.4f} VAL {n_val:+.4f} | position mismatches {mism}")
        assert abs(e_is - n_is) < 1e-6 and abs(e_val - n_val) < 1e-6 and mism == 0


if __name__ == "__main__":
    main()
