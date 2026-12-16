"""External-data features for World WXBTC15M windows. Offline; reads local caches only.

Timing: decision at book second s of window t (usable at t+s+1). Minute data use only candles that ENDED at or before t+s.
Binance positioning metrics (5-minute grid) use the latest stamp <= t+s-300 (aggregation/release delay, as pre-reg 15).
DVOL candle stamped T (start of minute) is treated as known at T+60.
"""
import gzip, io, json, zipfile, glob, os
import numpy as np

R = 'research/data/'
O = 1777593600                      # 1 May 2026, minute-grid origin
N = (1797292800 - O) // 60          # through 15 Dec 2026


def _grid():
    return np.full(N, np.nan)


def binance_spot():
    z = np.load(R + 'long-recent/btc_spot.npz')
    assert int(z['origin']) == O
    d = z['data'][:N]
    return d[:, 1], d[:, 2], d[:, 3]         # close, volume, taker-buy volume (index = minute start)


def coinbase():
    c = _grid(); v = _grid()
    for f in [R + 'coinbase-summer.json.gz', '../Spotter-T3/research/audit/data/coinbase-btcusd-1m.json.gz']:
        for t, lo, hi, op, cl, vol in json.load(gzip.open(f))['rows']:
            i = (t - O) // 60
            if 0 <= i < N and (t - O) % 60 == 0:
                c[i] = cl; v[i] = vol
    return c, v


def perp(coin):
    a = np.fromfile(R + f'um/{coin}USDT.f64', dtype='<f8').reshape(-1, 8)
    c = _grid(); n = min(N, len(a)); c[:n] = a[:n, 3]
    return c


def dvol():
    c = _grid()
    p = R + 'extdata/dvol.json'
    if os.path.exists(p):
        for ms, o, h, l, cl in json.load(open(p)):
            i = (ms // 1000 - O) // 60
            if 0 <= i < N: c[i] = cl
    return c


def metrics():
    """5-minute grid from local daily archives: OI, top-trader position LS, account LS, taker LS vol ratio."""
    M = {}
    for f in sorted(glob.glob(R + 'um/BTCUSDT-metrics-*.zip')):
        with zipfile.ZipFile(f) as z:
            rows = z.read(z.namelist()[0]).decode().splitlines()
        h = rows[0].split(',')
        ix = [h.index(k) for k in ('sum_open_interest', 'sum_toptrader_long_short_ratio', 'count_long_short_ratio',
                                   'sum_taker_long_short_vol_ratio')]
        for r in rows[1:]:
            x = r.split(',')
            from datetime import datetime, timezone
            ts = int(datetime.fromisoformat(x[0]).replace(tzinfo=timezone.utc).timestamp())
            if ts % 300: continue
            vals = tuple(float(x[i]) if x[i] else np.nan for i in ix)
            M[ts] = None if ts in M and M[ts] != vals else vals   # conflicting duplicates suppressed
    return M


def rstd(x, w):
    out = np.full(len(x), np.nan)
    xx = np.nan_to_num(x); m = np.isfinite(x).astype(float)
    cs = np.concatenate([[0], np.cumsum(xx)]); cs2 = np.concatenate([[0], np.cumsum(xx * xx)]); cn = np.concatenate([[0], np.cumsum(m)])
    n = cn[w:] - cn[:-w]
    mu = (cs[w:] - cs[:-w]) / np.maximum(n, 1)
    var = (cs2[w:] - cs2[:-w]) / np.maximum(n, 1) - mu ** 2
    out[w - 1:] = np.where(n >= w * .8, np.sqrt(np.maximum(var, 0)), np.nan)
    return out


def rmean(x, w):
    out = np.full(len(x), np.nan)
    xx = np.nan_to_num(x); m = np.isfinite(x).astype(float)
    cs = np.concatenate([[0], np.cumsum(xx)]); cn = np.concatenate([[0], np.cumsum(m)])
    n = cn[w:] - cn[:-w]
    out[w - 1:] = np.where(n >= w * .8, (cs[w:] - cs[:-w]) / np.maximum(n, 1), np.nan)
    return out


def build(times, s):
    """Return dict feature -> array aligned with times (window opens), for decision second s (multiple of 60)."""
    bc, bv, btb = binance_spot()
    cc, cv = coinbase()
    lb = np.log(bc); ret = np.diff(lb, prepend=np.nan)
    sd30, sd60, sd1440 = rstd(ret, 30), rstd(ret, 60), rstd(ret, 1440)
    prem = np.log(cc) - lb                                   # Coinbase USD minus Binance USDT, per minute close
    dprem = np.diff(prem, prepend=np.nan)
    psd = rstd(dprem, 1440)                                  # typical 1-minute premium change
    pmu, psd_l = rmean(prem, 1440), rstd(prem, 1440)
    cvz = cv / rmean(cv, 1440)
    dv = dvol()
    eth, sol = np.log(perp('ETH')), np.log(perp('SOL'))
    eret, sret = np.diff(eth, prepend=np.nan), np.diff(sol, prepend=np.nan)
    esd, ssd = rstd(eret, 60), rstd(sret, 60)
    M = metrics()

    t = np.asarray(times, dtype=np.int64)
    L = (t + s - O) // 60 - 1            # index of last completed minute (ends at t+s)
    F = {}
    lag = lambda a, k: a[L - k]
    sig = sd60[L]
    nr = lambda k: (lb[L] - lb[L - k]) / (sig * np.sqrt(k))
    F['r_ctl'] = nr(15)                                      # control: Binance momentum (already tested)
    # 1. Coinbase premium
    for k in (1, 5, 15, 60):
        F[f'dprem{k}'] = (prem[L] - prem[L - k]) / (psd[L] * np.sqrt(k))
    F['prem_z'] = (prem[L] - pmu[L - 1]) / psd_l[L - 1]
    us = np.array([(((x + s) % 86400) >= 13.5 * 3600) & (((x + s) % 86400) < 21 * 3600) & (((x // 86400) + 3) % 7 < 5) for x in t])
    F['dprem15_us'] = np.where(us, F['dprem15'], np.nan)
    F['dprem15_nonus'] = np.where(~us, F['dprem15'], np.nan)
    F['cbvol_x_r5'] = np.sign(nr(5)) * np.log(rmean(cvz, 5)[L])
    # 2. DVOL (annualised %, minute stamped at start, known at stamp+60 -> index L is fine)
    rv30 = sd30[L] * np.sqrt(525600) * 100
    rv1d = sd1440[L] * np.sqrt(525600) * 100
    F['ivrv30'] = np.log(dv[L] / rv30)
    F['ivrv1d'] = np.log(dv[L] / rv1d)
    for k in (5, 15, 60):
        F[f'ddvol{k}'] = np.log(dv[L] / dv[L - k])
    F['ddvol15_x_r15'] = F['ddvol15'] * np.sign(nr(15))
    F['dvol_lvl'] = dv[L]
    # 3. Positioning (5-minute metrics, stamp <= t+s-300)
    g = ((t + s - 300) // 300) * 300
    def met(j, back):
        out = np.full(len(t), np.nan)
        for i, x in enumerate(g):
            a, b = M.get(int(x)), M.get(int(x - back))
            if a and b and np.isfinite(a[j]) and np.isfinite(b[j]) and a[j] > 0 and b[j] > 0:
                out[i] = np.log(a[j] / b[j])
        return out
    def lvl(j):
        out = np.full(len(t), np.nan)
        for i, x in enumerate(g):
            a = M.get(int(x))
            if a and np.isfinite(a[j]) and a[j] > 0: out[i] = np.log(a[j])
        return out
    F['doi15'] = met(0, 900); F['doi60'] = met(0, 3600)
    F['doi15_x_r15'] = F['doi15'] * np.sign(nr(15))
    F['dtopls60'] = met(1, 3600); F['dacctls60'] = met(2, 3600)
    F['taker5'] = lvl(3)
    F['dtopls_minus_acct'] = F['dtopls60'] - F['dacctls60']
    # 4. Cross-asset (already tested in pre-regs 13/15/21; diagnostics only)
    for k in (1, 5):
        F[f'eth{k}'] = (eth[L] - eth[L - k]) / (esd[L] * np.sqrt(k)) - nr(k)
        F[f'sol{k}'] = (sol[L] - sol[L - k]) / (ssd[L] * np.sqrt(k)) - nr(k)
    return F
