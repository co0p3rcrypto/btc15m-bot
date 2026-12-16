"""Pre-registration 21 (screen stage): ten-minute BTC predictors on Binance history before World existed.

Frozen before running. Data: Binance BTCUSDT spot, ETHUSDT spot and BTCUSDT perpetual 1-minute candles, Jan 2021 - May 2026
(research/books/fetch-long.py). No World data is read here.

Construction mirrors World's 15-minute contract. Window t is 15-minute aligned.
  K  ~ mean of open and close of the minute before t (stand-in for the 60 s Chainlink TWAP strike)
  C  ~ mean of open and close of the final minute of the window
  decision at minute D in {2, 5}: price S = close of the last completed minute
  z  = ln(C/S) / (sigma60 * sqrt(remaining minutes - 0.5))   sigma60 = std of the previous 60 one-minute returns
Under efficient pricing that already uses spot, E[z | feature] = 0.

Features (all from completed minutes only), 19 in all, each tested at D=2 and D=5 (38 tests):
  r1, r5, r15, r60, r240, r1440      normalised past BTC returns
  tk5, tk15                          taker-buy imbalance 2*buy/volume - 1
  vsurge                             sign(r5) * log(5-minute volume / its 24 h mean)
  eth5, eth1                         ETH minus BTC normalised return
  dbasis15, basisz                   perp/spot log basis: 15-minute change, z-score of level vs previous 24 h
  range4h                            position of price in the previous 4 h close range, minus 0.5
  round                              (price mod 1000)/1000 - 0.5
  volshift                           sign(r15) * log(sigma15 / sigma120)
  slot                               mean z of the same UTC slot over the previous 90 days (past windows only)
  state                              ln(S/K)/(sigma60*sqrt(minutes elapsed))
  dow_slot                           mean z of the same weekday and UTC slot over the previous 26 weeks

Split: discovery 2021-01 .. 2023-12, validation 2024-01 .. 2026-05. Both are before World's history.

Survivor rule. All of the following must hold:
  * |t| >= 3 for the Pearson correlation of feature and z in both periods, same sign;
  * the mean z of the favourable extreme decile is >= 0.08 in both periods (about 3 points on a 50c binary);
  * the same decile's sign holds in at least 4 of the 6 calendar years 2021-2026.
Survivors go to a separate World pre-registration with thresholds frozen from discovery deciles. Non-survivors are dropped.
"""
import json
from datetime import datetime, timezone
import numpy as np

ROOT = 'research/data/long/'
load = lambda n: np.load(ROOT + n + '.npz')['data']
B, E, P = load('btc_spot'), load('eth_spot'), load('btc_perp')
ORIGIN = int(np.load(ROOT + 'btc_spot.npz')['origin'])
N = len(B)
bo, bc, bv, btb = B.T
ec = E[:, 1]
pc = P[:, 1]
lc = np.log(bc)
ret = np.diff(lc, prepend=np.nan)
eret = np.diff(np.log(ec), prepend=np.nan)
mid = (bo + bc) / 2

def rolling_std(x, w):
    s = np.full(len(x), np.nan)
    cs = np.nancumsum(np.nan_to_num(x)); cs2 = np.nancumsum(np.nan_to_num(x) ** 2)
    s[w:] = np.sqrt(np.maximum((cs2[w:] - cs2[:-w]) / w - ((cs[w:] - cs[:-w]) / w) ** 2, 0))
    return s  # s[i] uses x[i-w+1 .. i]... shifted below to use only completed minutes

def rsum(x, w):
    cs = np.concatenate([[0], np.cumsum(np.nan_to_num(x))])
    out = np.full(len(x), np.nan); out[w - 1:] = cs[w:] - cs[:-w]
    return out  # out[i] = sum x[i-w+1..i]

sd60, sd15, sd120 = rolling_std(ret, 60), rolling_std(ret, 15), rolling_std(ret, 120)
esd60 = rolling_std(eret, 60)
vol5, vol1440 = rsum(bv, 5), rsum(bv, 1440)
tb5, tb15, v15 = rsum(btb, 5), rsum(btb, 15), rsum(bv, 15)
basis = np.log(pc / bc)
bmean = rsum(basis, 1440) / 1440
bsd = rolling_std(basis, 1440)

windows = np.arange(0, N - 16, 15)
windows = windows[windows >= 1500]
rows = {D: {} for D in (2, 5)}
for D in (2, 5):
    last = windows + D - 1  # last completed minute index
    sig = sd60[last]
    rem = 15 - D
    K = mid[windows - 1]
    S = bc[last]
    C = mid[windows + 14]
    z = np.log(C / S) / (sig * np.sqrt(rem - .5))
    nr = lambda k: (lc[last] - lc[last - k]) / (sig * np.sqrt(k))
    f = {
        'r1': nr(1), 'r5': nr(5), 'r15': nr(15), 'r60': nr(60), 'r240': nr(240), 'r1440': nr(1440),
        'tk5': 2 * tb5[last] / vol5[last] - 1, 'tk15': 2 * tb15[last] / v15[last] - 1,
        'vsurge': np.sign(nr(5)) * np.log(vol5[last] / (vol1440[last] / 288)),
        'eth5': (np.log(ec[last] / ec[last - 5])) / (esd60[last] * np.sqrt(5)) - nr(5),
        'eth1': (np.log(ec[last] / ec[last - 1])) / esd60[last] - nr(1),
        'dbasis15': (basis[last] - basis[last - 15]) / bsd[last],
        'basisz': (basis[last] - bmean[last]) / bsd[last],
        'round': (S % 1000) / 1000 - .5,
        'volshift': np.sign(nr(15)) * np.log(sd15[last] / sd120[last]),
        'state': np.log(S / K) / (sig * np.sqrt(D)),
    }
    hi4 = np.array([np.nanmax(bc[i - 239:i + 1]) for i in last]); lo4 = np.array([np.nanmin(bc[i - 239:i + 1]) for i in last])
    f['range4h'] = (S - lo4) / (hi4 - lo4) - .5
    # Seasonal features from past windows only (z is known once the window closes, i.e. before the next window).
    slot = (windows % 96); dow = ((ORIGIN // 60 + windows) // 1440 + 3) % 7  # 1970-01-01 was a Thursday
    zz = np.where(np.isfinite(z), z, np.nan)
    slot_mean = np.full(len(windows), np.nan); dow_mean = np.full(len(windows), np.nan)
    for s_ in range(96):
        idx = np.where(slot == s_)[0]
        v = zz[idx]
        for j in range(len(idx)):
            past = v[max(0, j - 90):j]
            if np.isfinite(past).sum() >= 30: slot_mean[idx[j]] = np.nanmean(past)
        for d_ in range(7):
            jdx = idx[dow[idx] == d_]
            w_ = zz[jdx]
            for j in range(len(jdx)):
                past = w_[max(0, j - 26):j]
                if np.isfinite(past).sum() >= 10: dow_mean[jdx[j]] = np.nanmean(past)
    f['slot'] = slot_mean; f['dow_slot'] = dow_mean
    rows[D] = (z, f)

t_abs = ORIGIN + windows * 60
year = np.array([datetime.fromtimestamp(x, timezone.utc).year for x in t_abs])
split = int(datetime(2024, 1, 1, tzinfo=timezone.utc).timestamp())
periods = {'discovery': t_abs < split, 'validation': t_abs >= split}

def stat(x, z, m):
    ok = m & np.isfinite(x) & np.isfinite(z) & (np.abs(z) < 10)
    x, z = x[ok], z[ok]
    r = np.corrcoef(x, z)[0, 1]; t = r * np.sqrt((len(x) - 2) / (1 - r * r))
    lo, hi = np.quantile(x, [.1, .9])
    return {'n': int(len(x)), 'r': float(r), 't': float(t), 'low': float(z[x <= lo].mean()), 'high': float(z[x >= hi].mean()),
            'cut': [float(lo), float(hi)]}

out = []
for D in (2, 5):
    z, f = rows[D]
    for name, x in f.items():
        res = {k: stat(x, z, m) for k, m in periods.items()}
        d = res['discovery']; v = res['validation']
        sign = np.sign(d['t'])
        fav = 'high' if sign > 0 else 'low'
        favmean = lambda r: r[fav]  # z of the favourable decile; buying UP at high (t>0) or low (t<0) values
        years = []
        for y in range(2021, 2027):
            m = year == y
            ok = m & np.isfinite(x) & np.isfinite(z) & (np.abs(z) < 10)
            cut = d['cut'][1] if fav == 'high' else d['cut'][0]
            sel = ok & ((x >= cut) if fav == 'high' else (x <= cut))
            years.append(float(np.mean(z[sel])) if sel.sum() > 20 else None)
        survive = (abs(d['t']) >= 3 and abs(v['t']) >= 3 and np.sign(v['t']) == sign and
                   favmean(d) >= .08 and favmean(v) >= .08 and sum(1 for y in years if y and y > 0) >= 4)
        out.append({'D': D, 'feature': name, **{k: res[k] for k in res}, 'favourable': fav, 'years': years, 'survive': bool(survive)})
        print(f"D{D} {name:9s} disc t {d['t']:6.2f} dec {favmean(d):+.3f} | val t {v['t']:6.2f} dec {favmean(v):+.3f} | yrs {sum(1 for y in years if y and y>0)}/6 {'SURVIVE' if survive else ''}")
json.dump({'prereg': 'research/books/spotscreen.py', 'results': out}, open('research/books/spotscreen.json', 'w'), indent=1)
