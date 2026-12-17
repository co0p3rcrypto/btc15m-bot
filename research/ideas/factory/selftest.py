#!/usr/bin/env python3
"""Self-tests on synthetic data only (no market data needed).
Run: python3 -I -B selftest.py"""
import os
import sys
import math

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np  # noqa: E402
import fflib as F  # noqa: E402


def test_ffill_and_hold():
    e = np.array([0, 1, 0, 0, 0, 0, 1, 0], bool)
    x = np.array([0, 0, 0, 1, 0, 0, 0, 1], bool)
    assert F.ffill_leg(e, x).tolist() == [0, 1, 1, 0, 0, 0, 1, 0]
    ev = np.array([0, 1, 0, 0, -1, 0, 0, 0, 0], np.int8)
    assert F.hold(ev, 2).tolist() == [0, 1, 1, 0, -1, -1, 0, 0, 0]
    assert F.hold(ev, 1).tolist() == [0, 1, 0, 0, -1, 0, 0, 0, 0]


def test_null_invariants():
    rng = np.random.default_rng(1)
    for ls in (False, True):
        for _ in range(200):
            n = int(rng.integers(50, 400))
            raw = rng.integers(-1 if ls else 0, 2, size=n // 5).astype(np.int8)
            seg = np.repeat(raw, rng.integers(1, 9, size=len(raw)))
            out = F.shuffle_runs(seg, rng, ls)
            assert len(out) == len(seg)
            assert np.count_nonzero(out) == np.count_nonzero(seg)            # exposure kept
            st = lambda a: int(np.count_nonzero((a != 0) & (a != np.concatenate(([0], a[:-1])))))
            assert st(out) == st(seg), (st(out), st(seg))                   # trade count kept
            if not ls:
                assert set(np.unique(out)) <= set(np.unique(seg)) | {0}


def test_pnl_accounting():
    rng = np.random.default_rng(2)
    T = 24 * 40
    rmf = rng.normal(0, 0.01, T)
    pos = np.repeat(rng.integers(-1, 2, T // 6), 6).astype(np.int8)
    i0, i1 = 24, T
    dg, dt = F.daily_window(pos, rmf, i0, i1)
    naive_g = sum(pos[t - 1] * rmf[t] for t in range(i0, i1))
    naive_t = sum(abs(int(pos[t]) - int(pos[t - 1])) for t in range(i0, i1))
    assert abs(dg.sum() - naive_g) < 1e-12 and dt.sum() == naive_t
    h = F.hourly_net(pos, rmf, i0, i1)
    assert abs(h.sum() - (naive_g - F.COST_SIDE * naive_t)) < 1e-12
    # trade P&L reconciles with bar P&L when flat at both ends of the window
    pos2 = pos.copy()
    pos2[:i0] = 0
    pos2[-30:] = 0
    tp = F.trade_pnls(pos2, rmf, i0, i1)
    hb = F.hourly_net(pos2, rmf, i0, i1)
    assert abs(tp.sum() - hb.sum()) < 1e-9, (tp.sum(), hb.sum())


def test_bh_and_dsr():
    p = np.array([0.001, 0.008, 0.039, 0.041, 0.042, 0.06, 0.074, 0.205, 0.212, 0.216])
    rej, cut = F.bh_reject(p, 0.05)
    assert rej.sum() == 2 and abs(cut - 0.008) < 1e-12
    # with zero cross-trial variance the DSR equals the probabilistic SR vs 0
    sr0 = F.expected_max_sr(1000, 0.0)
    assert sr0 == 0.0
    d = F.deflated_sr(np.array([0.1]), np.array([0.0]), np.array([3.0]), 101, sr0)[0]
    assert abs(d - 0.5 * math.erfc(-(0.1 * 10 / math.sqrt(1 + 0.5 * 0.01)) / math.sqrt(2))) < 1e-12
    # E[max] of N iid standard normals ~ 3.2 for N = 1000 (approximation used by the DSR)
    assert 3.1 < F.expected_max_sr(1000, 1.0) < 3.4


def test_rstd_prefix_invariance():
    rng = np.random.default_rng(3)
    x = np.cumsum(rng.normal(0, 0.01, 3000)) + 11.0
    a = F.rstd(x, 168)
    b = F.rstd(x[:2000], 168)
    assert np.array_equal(a[:2000][~np.isnan(b)], b[~np.isnan(b)])
    assert np.allclose(a[500], np.std(x[500 - 167:501]))


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
