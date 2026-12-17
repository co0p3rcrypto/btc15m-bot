"""Strategy-factory library: data loading with hard cutoffs, causal indicators,
the strategy grammar, the position builder, P&L, statistics (Sharpe, DSR, BH,
Monte Carlo) and the random-timing null. See PREREG.md for the definitions.

Conventions
  pos[t]  in {-1,0,1}: position decided with information up to the close of bar t,
          held over bar t+1.
  rmf[t]  = close[t]/close[t-1] - 1 - funding[t]  (funding accrued during bar t;
          longs pay positive funding, shorts receive it).
  bar P&L at t = pos[t-1]*rmf[t] - COST_SIDE*|pos[t]-pos[t-1]|  (unit notional, 1x).
"""
import os
import sys
import math
import hashlib
from datetime import datetime, timezone
from statistics import NormalDist

sys.dont_write_bytecode = True
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data")
CACHE = os.path.join(DATA, "cache")

SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT", "LTCUSDT", "DOGEUSDT", "BNBUSDT", "ADAUSDT"]
COST_SIDE = 0.00065          # 0.045% taker + 0.02% slippage, per side
HOUR_MS = 3_600_000
DAY_MS = 24 * HOUR_MS
SEED = 20261217
GAMMA = 0.5772156649015329   # Euler-Mascheroni
ND = NormalDist()


def utc_ms(y, m, d=1):
    return int(datetime(y, m, d, tzinfo=timezone.utc).timestamp() * 1000)


IS_START = utc_ms(2021, 1, 1)
VAL_START = utc_ms(2024, 1, 1)
HOLD_START = utc_ms(2025, 7, 1)
HOLD_END = utc_ms(2026, 12, 1)   # exclusive (last bar 2026-11-30 23:00 UTC)
IS_BLOCKS = [utc_ms(2021, 1, 1), utc_ms(2021, 10, 1), utc_ms(2022, 7, 1), utc_ms(2023, 4, 1), utc_ms(2024, 1, 1)]

DIRS = ["L", "S", "LS"]
EXITS = ["rule", 1, 4, 12, 24, 72]
FILTERS = ["none", "hi", "lo"]


# ----------------------------------------------------------------------------- data
def load(sym, end_ms):
    """Load the hourly grid for `sym`, hard-truncated to bars with open < end_ms."""
    path = os.path.join(DATA, "hourly", f"{sym}.npz")
    with np.load(path, allow_pickle=False) as z:
        t = z["open_ms"]
        keep = t < end_ms
        d = {k: np.array(z[k][keep]) for k in z.files}
    if len(d["open_ms"]) == 0 or d["open_ms"][-1] >= end_ms:
        raise AssertionError("cutoff violated")
    return d


def idx_of(open_ms, t_ms):
    i = int(np.searchsorted(open_ms, t_ms))
    if i < len(open_ms) and open_ms[i] != t_ms:
        raise AssertionError("grid misaligned")
    return i


# ----------------------------------------------------------------------- indicators
def sma(x, n):
    out = np.full(len(x), np.nan)
    if len(x) < n:
        return out
    c = np.cumsum(np.concatenate(([0.0], x)))
    out[n - 1:] = (c[n:] - c[:-n]) / n
    return out


def rstd(x, n):
    """Rolling population std over the window ending at t (inclusive).
    Exact two-pass per window (no global statistics), so the value at t depends
    only on x[t-n+1..t]: screening (truncated) and holdout (full) runs agree bit-for-bit."""
    out = np.full(len(x), np.nan)
    if len(x) < n:
        return out
    w = np.lib.stride_tricks.sliding_window_view(x, n)
    res = np.empty(w.shape[0])
    for lo in range(0, w.shape[0], 4096):
        res[lo:lo + 4096] = w[lo:lo + 4096].std(axis=1)
    out[n - 1:] = res
    return out


def shift(x, k=1):
    out = np.full(len(x), np.nan)
    out[k:] = x[:-k]
    return out


def prev_max(x, n):
    """max(x[t-n .. t-1]) (previous n bars, excluding t)."""
    out = np.full(len(x), np.nan)
    w = np.lib.stride_tricks.sliding_window_view(x, n).max(axis=1)
    out[n:] = w[: len(x) - n]
    return out


def prev_min(x, n):
    out = np.full(len(x), np.nan)
    w = np.lib.stride_tricks.sliding_window_view(x, n).min(axis=1)
    out[n:] = w[: len(x) - n]
    return out


def rsi_wilder(close, n):
    d = np.diff(close, prepend=close[0])
    g = np.maximum(d, 0.0).tolist()
    l = np.maximum(-d, 0.0).tolist()
    out = np.full(len(close), np.nan)
    if len(close) <= n:
        return out
    ag = sum(g[1:n + 1]) / n
    al = sum(l[1:n + 1]) / n
    res = [math.nan] * len(close)
    a = 1.0 / n
    for t in range(n, len(close)):
        if t > n:
            ag += a * (g[t] - ag)
            al += a * (l[t] - al)
        res[t] = 100.0 if al == 0 else 100.0 - 100.0 / (1.0 + ag / al)
    return np.array(res)


def zscore_prev(x, n):
    """(x_t - mean(x[t-n..t-1])) / std(x[t-n..t-1])."""
    m = shift(sma(x, n), 1)
    s = shift(rstd(x, n), 1)
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(s > 0, (x - m) / s, np.nan)


def indicators(d):
    c = d["close"]
    lc = np.log(c)
    lr = np.diff(lc, prepend=lc[0])
    r = np.diff(c, prepend=c[0]) / np.concatenate(([c[0]], c[:-1]))
    rv24 = rstd(lr, 24)
    rv720 = rstd(lr, 720)
    qv = d["quote_vol"]
    share = np.where(qv > 0, d["taker_buy_quote"] / np.where(qv > 0, qv, 1.0), 0.5)
    nxt = d["open_ms"] + HOUR_MS  # the bar that pos[t] is held over
    ind = {
        "close": c, "high": d["high"], "low": d["low"], "lc": lc, "r": r,
        "rmf": r - d["funding"],
        "rv720": rv720,
        "hi": (rv24 > rv720), "lo": (rv24 <= rv720),
        "vz": zscore_prev(np.log(qv + 1.0), 168),
        "tz": zscore_prev(share, 168),
        "hour_next": ((nxt // HOUR_MS) % 24).astype(np.int16),
        "dow_next": (((nxt // DAY_MS) + 3) % 7).astype(np.int16),  # Mon=0 .. Sun=6
        "_cache": {},
    }
    return ind


def _get(ind, key, fn):
    cache = ind["_cache"]
    if key not in cache:
        cache[key] = fn()
    return cache[key]


# -------------------------------------------------------------------------- grammar
MA_PAIRS = [(5, 20), (10, 50), (12, 72), (20, 100), (24, 168), (50, 200), (100, 400), (168, 720)]
DON_N = [24, 48, 96, 168, 336]
TSM_N = [24, 72, 168, 336, 720]
TSM_TH = [0.0, 1.0]
Z_N = [24, 72, 168]
Z_TH = [1.5, 2.5]
RSI_N = [2, 14, 24]
RSI_BANDS = [(15, 85), (30, 70)]
VOL_M = [2.0, 3.0]
TAK_M = [1.5, 2.5]
CAL_LEN = [1, 4, 8]


def base_signals():
    """Every (family, params) of the event families, in a fixed order."""
    out = []
    out += [("ma", p) for p in MA_PAIRS]
    out += [("donchian", (n,)) for n in DON_N]
    out += [("tsmom", (n, th)) for n in TSM_N for th in TSM_TH]
    out += [("zscore", (n, th, mode)) for n in Z_N for th in Z_TH for mode in ("revert", "breakout")]
    out += [("rsi", (n, lo, hi, mode)) for n in RSI_N for (lo, hi) in RSI_BANDS for mode in ("revert", "trend")]
    out += [("volshock", (m, mode)) for m in VOL_M for mode in ("follow", "fade")]
    out += [("taker", (m, mode)) for m in TAK_M for mode in ("follow", "fade")]
    return out


def calendar_signals():
    out = [("cal_hour", (h, k)) for k in CAL_LEN for h in range(24)]
    out += [("cal_dow", (dd,)) for dd in range(7)]
    out += [("cal_weekend", ())]
    return out


def grammar():
    """Full ordered list of configurations: (sym, fam, params, dir, exit, filt)."""
    cfgs = []
    for sym in SYMBOLS:
        for fam, p in base_signals():
            for dr in DIRS:
                for ex in EXITS:
                    for fl in FILTERS:
                        cfgs.append((sym, fam, p, dr, ex, fl))
        for fam, p in calendar_signals():
            for dr in DIRS:
                cfgs.append((sym, fam, p, dr, "rule", "none"))
    return cfgs


def cfg_id(cfg):
    sym, fam, p, dr, ex, fl = cfg
    ps = ",".join(str(x) for x in p)
    return f"{sym}|{fam}({ps})|{dr}|{'rule' if ex == 'rule' else 'H' + str(ex)}|{fl}"


def describe(cfg):
    sym, fam, p, dr, ex, fl = cfg
    side = {"L": "long-only", "S": "short-only", "LS": "long/short"}[dr]
    if fam == "ma":
        core = f"SMA{p[0]}/SMA{p[1]} cross (trend)"
        rule = "exit when the cross reverses"
    elif fam == "donchian":
        core = f"{p[0]}-bar Donchian breakout"
        rule = f"exit on opposite {p[0] // 2}-bar channel break"
    elif fam == "tsmom":
        core = f"{p[0]}-bar time-series momentum, abs(z)>{p[1]:g}"
        rule = "exit when momentum z crosses 0"
    elif fam == "zscore":
        core = f"z-score of log close vs {p[0]}-bar mean, abs(z)>{p[1]:g}, {p[2]}"
        rule = "exit when z crosses 0"
    elif fam == "rsi":
        core = f"RSI({p[0]}) {p[1]}/{p[2]}, {p[3]}"
        rule = "exit when RSI crosses 50"
    elif fam == "volshock":
        core = f"volume shock z>{p[0]:g} (vs 168h), {p[1]} the bar's direction"
        rule = "exit on the next opposite shock"
    elif fam == "taker":
        core = f"taker-buy share z beyond ±{p[0]:g} (vs 168h), {p[1]}"
        rule = "exit when z crosses 0"
    elif fam == "cal_hour":
        core = f"hour-of-day window {p[0]:02d}:00 UTC for {p[1]}h"
        rule = "in position only inside the window" + (" (short outside)" if dr == "LS" else "")
    elif fam == "cal_dow":
        core = f"day-of-week {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][p[0]]} (UTC)"
        rule = "in position only on that day" + (" (short otherwise)" if dr == "LS" else "")
    else:
        core = "weekend (Sat+Sun UTC)"
        rule = "in position only on weekends" + (" (short on weekdays)" if dr == "LS" else "")
    exit_txt = rule if ex == "rule" else f"hold {ex}h after the latest signal"
    filt = {"none": "", "hi": ", only while 24h vol > 30d vol", "lo": ", only while 24h vol <= 30d vol"}[fl]
    return f"{sym.replace('USDT', '')} 1h: {core}; {side}; {exit_txt}{filt}"


# ------------------------------------------------------------------ signal builders
def signals(ind, fam, p):
    c = ind["close"]
    if fam == "ma":
        f = _get(ind, ("sma", p[0]), lambda: sma(c, p[0]))
        s = _get(ind, ("sma", p[1]), lambda: sma(c, p[1]))
        with np.errstate(invalid="ignore"):
            state = (np.sign(f - s)).astype(np.float64)
        state = np.nan_to_num(state, nan=0.0).astype(np.int8)
        prev = np.concatenate(([0], state[:-1])).astype(np.int8)
        return {"state": state, "evL": (state > 0) & (prev <= 0), "evS": (state < 0) & (prev >= 0)}
    if fam == "donchian":
        n = p[0]
        hh = _get(ind, ("hh", n), lambda: prev_max(ind["high"], n))
        ll = _get(ind, ("ll", n), lambda: prev_min(ind["low"], n))
        hh2 = _get(ind, ("hh", n // 2), lambda: prev_max(ind["high"], n // 2))
        ll2 = _get(ind, ("ll", n // 2), lambda: prev_min(ind["low"], n // 2))
        with np.errstate(invalid="ignore"):
            le, se = c > hh, c < ll
            lx, sx = c < ll2, c > hh2
        return {"le": le, "lx": lx, "se": se, "sx": sx, "evL": le, "evS": se}
    if fam == "tsmom":
        n, th = p
        lc = ind["lc"]
        z = _get(ind, ("tsz", n), lambda: (lc - shift(lc, n)) / (ind["rv720"] * math.sqrt(n)))
        with np.errstate(invalid="ignore"):
            le, se = z > th, z < -th
            lx, sx = z < 0, z > 0
        return {"le": le, "lx": lx, "se": se, "sx": sx, "evL": le, "evS": se}
    if fam == "zscore":
        n, th, mode = p
        lc = ind["lc"]
        def mk():
            m, s = sma(lc, n), rstd(lc, n)
            with np.errstate(invalid="ignore", divide="ignore"):
                return np.where(s > 0, (lc - m) / s, np.nan)
        z = _get(ind, ("z", n), mk)
        with np.errstate(invalid="ignore"):
            if mode == "revert":
                le, se, lx, sx = z < -th, z > th, z > 0, z < 0
            else:
                le, se, lx, sx = z > th, z < -th, z < 0, z > 0
        return {"le": le, "lx": lx, "se": se, "sx": sx, "evL": le, "evS": se}
    if fam == "rsi":
        n, lo, hi, mode = p
        r = _get(ind, ("rsi", n), lambda: rsi_wilder(c, n))
        with np.errstate(invalid="ignore"):
            if mode == "revert":
                le, se, lx, sx = r < lo, r > hi, r > 50, r < 50
            else:
                le, se, lx, sx = r > hi, r < lo, r < 50, r > 50
        return {"le": le, "lx": lx, "se": se, "sx": sx, "evL": le, "evS": se}
    if fam == "volshock":
        m, mode = p
        with np.errstate(invalid="ignore"):
            shock = ind["vz"] > m
        up, dn = shock & (ind["r"] > 0), shock & (ind["r"] < 0)
        if mode == "follow":
            le, se = up, dn
        else:
            le, se = dn, up
        return {"le": le, "lx": se, "se": se, "sx": le, "evL": le, "evS": se}
    if fam == "taker":
        m, mode = p
        tz = ind["tz"]
        with np.errstate(invalid="ignore"):
            if mode == "follow":
                le, se, lx, sx = tz > m, tz < -m, tz < 0, tz > 0
            else:
                le, se, lx, sx = tz < -m, tz > m, tz > 0, tz < 0
        return {"le": le, "lx": lx, "se": se, "sx": sx, "evL": le, "evS": se}
    if fam == "cal_hour":
        h, k = p
        return {"cal": ((ind["hour_next"] - h) % 24) < k}
    if fam == "cal_dow":
        return {"cal": ind["dow_next"] == p[0]}
    if fam == "cal_weekend":
        return {"cal": ind["dow_next"] >= 5}
    raise ValueError(fam)


def ffill_leg(entry, exit_):
    T = len(entry)
    act = np.full(T, -1, np.int8)
    act[exit_] = 0
    act[entry] = 1  # entry wins ties
    ar = np.arange(T)
    idx = np.maximum.accumulate(np.where(act >= 0, ar, -1))
    return np.where(idx >= 0, act[np.maximum(idx, 0)], 0).astype(np.int8)


def hold(ev, H):
    """Hold the side of the most recent non-zero event for H bars (re-trigger restarts)."""
    T = len(ev)
    ar = np.arange(T)
    idx = np.maximum.accumulate(np.where(ev != 0, ar, -1))
    ok = (idx >= 0) & ((ar - idx) < H)
    return np.where(ok, ev[np.maximum(idx, 0)], 0).astype(np.int8)


def build_position(ind, cfg):
    sym, fam, p, dr, ex, fl = cfg
    sig = _get(ind, ("sig", fam, p), lambda: signals(ind, fam, p))
    if "cal" in sig:
        w = sig["cal"].astype(np.int8)
        return {"L": w, "S": -w, "LS": (2 * w - 1)}[dr].astype(np.int8)
    if ex == "rule":
        if "state" in sig:
            s = sig["state"]
            pos = s if dr == "LS" else (np.maximum(s, 0) if dr == "L" else np.minimum(s, 0))
        else:
            lg = ffill_leg(sig["le"], sig["lx"]) if dr in ("L", "LS") else 0
            sg = ffill_leg(sig["se"], sig["sx"]) if dr in ("S", "LS") else 0
            pos = lg - sg if dr == "LS" else (lg if dr == "L" else -sg)
    else:
        evL = sig["evL"].astype(np.int8)
        evS = sig["evS"].astype(np.int8)
        ev = evL if dr == "L" else (-evS if dr == "S" else evL - evS)
        pos = hold(ev.astype(np.int8), int(ex))
    pos = np.asarray(pos, dtype=np.int8)
    if fl != "none":
        pos = (pos * ind[fl].astype(np.int8)).astype(np.int8)
    return pos


def path_key(sym, seg):
    return sym + ":" + hashlib.blake2b(np.ascontiguousarray(seg).tobytes(), digest_size=16).hexdigest()


# ---------------------------------------------------------------------------- P&L
def daily_window(pos, rmf, i0, i1):
    """Daily (UTC) gross P&L incl. funding and daily turnover (sides) over bars [i0, i1)."""
    p_prev = pos[i0 - 1:i1 - 1].astype(np.float64)
    gross = p_prev * rmf[i0:i1]
    turn = np.abs(pos[i0:i1].astype(np.int16) - pos[i0 - 1:i1 - 1].astype(np.int16))
    return gross.reshape(-1, 24).sum(axis=1), turn.reshape(-1, 24).sum(axis=1)


def n_trades(pos, a, b):
    seg, prev = pos[a:b], pos[a - 1:b - 1]
    return int(np.count_nonzero((seg != 0) & (seg != prev)))


def trade_pnls(pos, rmf, a, b, cost_side=COST_SIDE):
    """Net P&L of each trade that starts in [a, b) (marked to market at the array end)."""
    T = len(pos)
    seg, prev = pos[a:b], pos[a - 1:b - 1]
    starts = a + np.flatnonzero((seg != 0) & (seg != prev))
    if len(starts) == 0:
        return np.zeros(0)
    chg = np.flatnonzero(pos[1:] != pos[:-1]) + 1
    j = np.searchsorted(chg, starts, side="right")
    ends = np.where(j < len(chg), chg[np.minimum(j, len(chg) - 1)], T - 1)
    cr = np.cumsum(rmf)
    expo = pos[starts].astype(np.float64) * (cr[ends] - cr[starts])
    return expo - 2.0 * cost_side


def hourly_net(pos, rmf, i0, i1, cost_side=COST_SIDE):
    p_prev = pos[i0 - 1:i1 - 1].astype(np.float64)
    turn = np.abs(pos[i0:i1].astype(np.int16) - pos[i0 - 1:i1 - 1].astype(np.int16))
    return p_prev * rmf[i0:i1] - cost_side * turn


# ------------------------------------------------------------------------ null model
def shuffle_runs(seg, rng, ls):
    """Random-timing clone of a position segment: permute non-flat run lengths among
    non-flat runs and flat run lengths among flat runs; keeps trade count, exposure and
    the holding-time distribution. LS clones get a random starting side per chain of
    back-to-back trades and then alternate (so trades never merge)."""
    n = len(seg)
    if n == 0:
        return seg.copy()
    b = np.flatnonzero(seg[1:] != seg[:-1]) + 1
    starts = np.concatenate(([0], b))
    lens = np.diff(np.concatenate((starts, [n])))
    vals = seg[starts].astype(np.int8).copy()
    nz = vals != 0
    if not nz.any():
        return seg.copy()
    lens = lens.copy()
    lens[nz] = rng.permutation(lens[nz])
    if (~nz).any():
        lens[~nz] = rng.permutation(lens[~nz])
    if ls:
        prev_nz = np.concatenate(([False], nz[:-1]))
        cstart = nz & ~prev_nz
        cid = np.cumsum(cstart) - 1
        ar = np.arange(len(vals))
        last = np.maximum.accumulate(np.where(cstart, ar, 0))
        k = ar - last
        first = rng.choice(np.array([-1, 1], dtype=np.int8), size=int(cstart.sum()))
        vals[nz] = (first[cid[nz]] * np.where(k[nz] % 2 == 0, 1, -1)).astype(np.int8)
    return np.repeat(vals, lens).astype(np.int8)


def null_position(pos_real, cfg_index, dr, cuts):
    """Clone with runs shuffled separately inside each [cuts[i], cuts[i+1])."""
    rng = np.random.default_rng([SEED, int(cfg_index)])
    out = pos_real.copy()
    for a, b in zip(cuts[:-1], cuts[1:]):
        out[a:b] = shuffle_runs(pos_real[a:b], rng, dr == "LS")
    return out


# ------------------------------------------------------------------------ statistics
def ann_sharpe(x, axis=-1):
    x = np.asarray(x, dtype=np.float64)
    m = x.mean(axis=axis)
    s = x.std(axis=axis, ddof=1)
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(s > 0, m / s * math.sqrt(365.0), 0.0)


def moments(x, axis=-1):
    """Per-period Sharpe, skewness, (non-excess) kurtosis along axis."""
    x = np.asarray(x, dtype=np.float64)
    m = x.mean(axis=axis, keepdims=True)
    dev = x - m
    s2 = (dev ** 2).mean(axis=axis)
    s = np.sqrt(s2)
    with np.errstate(invalid="ignore", divide="ignore"):
        sr = np.where(s > 0, np.squeeze(m, axis=axis) / x.std(axis=axis, ddof=1), 0.0)
        sk = np.where(s > 0, (dev ** 3).mean(axis=axis) / s ** 3, 0.0)
        ku = np.where(s > 0, (dev ** 4).mean(axis=axis) / s2 ** 2, 3.0)
    return sr, sk, ku


def norm_cdf(z):
    z = np.asarray(z, dtype=np.float64)
    f = np.frompyfunc(lambda v: 0.5 * math.erfc(-v / math.sqrt(2.0)) if v == v else math.nan, 1, 1)
    return f(z).astype(np.float64)


def expected_max_sr(n_trials, var_sr):
    n = float(n_trials)
    return math.sqrt(var_sr) * ((1 - GAMMA) * ND.inv_cdf(1 - 1 / n) + GAMMA * ND.inv_cdf(1 - 1 / (n * math.e)))


def deflated_sr(sr, skew, kurt, T, sr0):
    den = 1.0 - skew * sr + (kurt - 1.0) / 4.0 * sr ** 2
    with np.errstate(invalid="ignore", divide="ignore"):
        z = np.where(den > 0, (sr - sr0) * math.sqrt(T - 1) / np.sqrt(np.where(den > 0, den, 1.0)), -np.inf)
    return norm_cdf(z)


def bh_reject(p, q):
    p = np.asarray(p, dtype=np.float64)
    m = len(p)
    order = np.argsort(p, kind="stable")
    ranked = p[order]
    ok = ranked <= q * np.arange(1, m + 1) / m
    if not ok.any():
        return np.zeros(m, dtype=bool), None
    cut = ranked[np.flatnonzero(ok).max()]
    return p <= cut, float(cut)


def onesided_p(x, axis=-1):
    """p-value for H0: mean <= 0 from the t-statistic (normal approximation)."""
    x = np.asarray(x, dtype=np.float64)
    n = x.shape[axis]
    m = x.mean(axis=axis)
    s = x.std(axis=axis, ddof=1)
    with np.errstate(invalid="ignore", divide="ignore"):
        t = np.where(s > 0, m / s * math.sqrt(n), -np.inf)
    return 1.0 - norm_cdf(t), t


def mc_maxdd_p95(trades, rng, n_sims=1000):
    k = len(trades)
    if k == 0:
        return float("nan")
    res = []
    for lo in range(0, n_sims, 250):
        m = min(250, n_sims - lo)
        perm = rng.permuted(np.tile(trades, (m, 1)), axis=1)
        eq = np.concatenate((np.zeros((m, 1)), np.cumsum(perm, axis=1)), axis=1)
        res.append((np.maximum.accumulate(eq, axis=1) - eq).max(axis=1))
    return float(np.percentile(np.concatenate(res), 95))


def li_ji_meff(eigs):
    eigs = np.clip(np.asarray(eigs, dtype=np.float64), 0, None)
    return float(np.sum((eigs >= 1).astype(float) + (eigs - np.floor(eigs))))


def compounded_stats(h_net, hours_per_year=8760.0):
    eq = np.cumprod(1.0 + h_net)
    peak = np.maximum.accumulate(np.concatenate(([1.0], eq)))[1:]
    maxdd = float(np.max(1.0 - eq / peak)) if len(eq) else 0.0
    years = len(h_net) / hours_per_year
    final = float(eq[-1]) if len(eq) else 1.0
    cagr = final ** (1.0 / years) - 1.0 if final > 0 and years > 0 else -1.0
    return {"total_return": final - 1.0, "cagr": cagr, "max_drawdown": maxdd}


def profit_factor(tr):
    pos = tr[tr > 0].sum()
    neg = -tr[tr < 0].sum()
    return float(pos / neg) if neg > 0 else (float("inf") if pos > 0 else float("nan"))
