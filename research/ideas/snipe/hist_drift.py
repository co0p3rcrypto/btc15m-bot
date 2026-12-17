"""Historical drift around the hourly funding timestamp on Hyperliquid (main perps + HIP-3).

Inputs (written by fetch_hist.mjs): data/snipe/hist/{universe.json, funding/*.json, candles/*.json.gz}.
For each coin-hour T with a realised funding rate f (fundingHistory row at T):
  adverse drift = sign(f) * (P_exit / P_entry - 1)  (positive = price moved against the side that RECEIVES funding)
  snipe gross   = |f| - adverse drift ; net = gross - 2*fee
Prices are 1-minute candle closes (last trade in the minute), so close of minute 58 = price at ~T-60s.
Windows: A 58->00 (T-60s -> T+60s), B 58->01 (T-60s -> T+120s), C 59->00 (T-0 -> T+60s),
         pre 57->59 (T-120s -> T), post 59->01 (T -> T+120s), placebo 28->30 (same coin-hour, T-1860s -> T-1740s).
The realised rate is used as the signal (at T-30s about 99% of the hour's 5-second premium samples are in; label: slight look-ahead).
Usage: python3 -I hist_drift.py  -> prints tables and writes ideas/snipe/hist_result.json
"""
import json, gzip, os, glob, math, sys
import numpy as np

BASE = '/Users/cooperthorne/Downloads/btc15m-bot/research'
HD = f'{BASE}/data/snipe/hist'
OUTJ = f'{BASE}/ideas/snipe/hist_result.json'
H = 3600000
TAKER, MAKER = 4.5, 1.5  # bp, base tier, validator-operated perps


def fee_mult(c):
    """HIP-3 fee multiplier from the fee formula in the docs (deployerFeeScale, growthMode)."""
    if c['dex'] == 'main':
        return 1.0
    fs = float(c.get('feeScale') or 1.0)
    scale = fs + 1 if fs < 1 else fs * 2
    gm = 0.1 if c.get('growthMode') == 'enabled' else 1.0
    return scale * gm


def bucket(a):
    a = abs(a) * 1e4  # bp/h
    if a < 1: return '<1bp'
    if a < 3: return '1-3bp'
    if a < 10: return '3-10bp'
    return '>=10bp'


def load():
    uni = json.load(open(f'{HD}/universe.json'))
    rows = []
    for c in uni['coins']:
        fn = c['coin'].replace(':', '_').replace('/', '_')
        ff, cf = f'{HD}/funding/{fn}.json', f'{HD}/candles/{fn}.json.gz'
        if not (os.path.exists(ff) and os.path.exists(cf)):
            continue
        fund = json.load(open(ff))
        cand = json.loads(gzip.open(cf).read())
        if not cand:
            continue
        close = {r[0]: r[4] for r in cand}
        vol = {r[0]: r[5] * r[4] for r in cand}
        fm = fee_mult(c)
        for f in fund:
            T = (f['time'] // H) * H
            rate = float(f['fundingRate'])
            def px(minute_start):
                return close.get(minute_start)
            p = {k: px(T + k * 60000) for k in (-33, -32, -31, -30, -29, -28, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4)}
            # close of minute 58 = candle starting T-2min; close of minute 59 = candle starting T-1min, etc.
            c57, c58, c59, c00, c01 = p[-3], p[-2], p[-1], p[0], p[1]
            c28, c30 = p[-32], p[-30]
            if None in (c58, c59, c00, c01):
                continue
            s = 1.0 if rate > 0 else (-1.0 if rate < 0 else 0.0)
            def adv(a, b):
                return None if (a is None or b is None) else s * (b / a - 1) * 1e4
            ev = [adv(p[k - 1], p[k]) for k in range(-5, 5)]  # signed 1-minute returns for minutes ending T-4min..T+5min
            rows.append(dict(coin=c['coin'], dex=c['dex'], T=T, rate=rate, abp=abs(rate) * 1e4, b=bucket(rate), fm=fm,
                             A=adv(c58, c00), B=adv(c58, c01), C=adv(c59, c00), pre=adv(c57, c59), post=adv(c59, c01),
                             plac=adv(c28, c30), ev=ev, vlm=sum(vol.get(T + k * 60000, 0) for k in range(-60, 0))))
    return uni, rows


def stats(x):
    x = np.array([v for v in x if v is not None and not math.isnan(v)], dtype=float)
    n = len(x)
    if n < 2:
        return dict(n=n, mean=float(x.mean()) if n else None, se=None, t=None, med=float(np.median(x)) if n else None)
    m, sd = x.mean(), x.std(ddof=1)
    return dict(n=n, mean=round(float(m), 3), se=round(float(sd / math.sqrt(n)), 3), t=round(float(m / (sd / math.sqrt(n))), 2) if sd > 0 else None,
                med=round(float(np.median(x)), 3))


def clustered_t(rows, key):
    """t-stat clustering by funding hour T (sum of within-hour means)."""
    by = {}
    for r in rows:
        v = r[key]
        if v is None:
            continue
        by.setdefault(r['T'], []).append(v)
    m = np.array([np.mean(v) for v in by.values()])
    if len(m) < 3 or m.std(ddof=1) == 0:
        return None
    return round(float(m.mean() / (m.std(ddof=1) / math.sqrt(len(m)))), 2)


def summarise(rows, label):
    out = {}
    order = ['<1bp', '1-3bp', '3-10bp', '>=10bp']
    print(f'\n=== {label}: coin-hours={len(rows)} coins={len(set(r["coin"] for r in rows))} hours={len(set(r["T"] for r in rows))}')
    print(f'{"bucket":8s} {"n":>6s} {"coins":>5s} {"|f|bp":>6s} | {"advA 58->00":>18s} {"tA_cl":>6s} | {"advB 58->01":>18s} | {"pre 57->59":>14s} {"post 59->01":>14s} | {"placebo":>14s} | {"grossA":>7s} {"netTkA":>7s} {"netMkA":>7s} {"hitTk":>6s}')
    for b in order:
        rs = [r for r in rows if r['b'] == b]
        if not rs:
            continue
        sA, sB, sP, sQ, sPl = stats([r['A'] for r in rs]), stats([r['B'] for r in rs]), stats([r['pre'] for r in rs]), stats([r['post'] for r in rs]), stats([r['plac'] for r in rs])
        gross = [r['abp'] - r['A'] for r in rs]
        netT = [r['abp'] - r['A'] - 2 * TAKER * r['fm'] for r in rs]
        netM = [r['abp'] - r['A'] - 2 * MAKER * r['fm'] for r in rs]
        hit = float(np.mean([v > 0 for v in netT]))
        o = dict(n=len(rs), coins=len(set(r['coin'] for r in rs)), mean_abs_rate_bp=round(float(np.mean([r['abp'] for r in rs])), 3),
                 advA=sA, advA_t_clusterT=clustered_t(rs, 'A'), advB=sB, pre=sP, post=sQ, placebo=sPl, advC=stats([r['C'] for r in rs]),
                 gross=stats(gross), net_taker=stats(netT), net_maker=stats(netM), hit_taker=round(hit, 3),
                 mean_fee_mult=round(float(np.mean([r['fm'] for r in rs])), 3))
        out[b] = o
        f = lambda s: f"{s['mean']:+7.2f}±{s['se']:.2f}" if s['se'] is not None else f"{s['mean']}"
        print(f"{b:8s} {o['n']:6d} {o['coins']:5d} {o['mean_abs_rate_bp']:6.2f} | {f(sA):>18s} {str(o['advA_t_clusterT']):>6s} | {f(sB):>18s} | {f(sP):>14s} {f(sQ):>14s} | {f(sPl):>14s} | {o['gross']['mean']:+7.2f} {o['net_taker']['mean']:+7.2f} {o['net_maker']['mean']:+7.2f} {hit:6.2f}")
    return out


def event_study(rows, label):
    order = ['<1bp', '1-3bp', '3-10bp', '>=10bp']
    print(f'\n--- {label}: mean signed 1-min return (bp, + = against receiver), minute ending at T+k min')
    print('bucket   ' + ' '.join(f'{k:>7d}' for k in range(-4, 6)))
    res = {}
    for b in order:
        rs = [r for r in rows if r['b'] == b]
        if not rs:
            continue
        cols = []
        for i in range(10):
            v = [r['ev'][i] for r in rs if r['ev'][i] is not None]
            cols.append(round(float(np.mean(v)), 2) if v else None)
        res[b] = cols
        print(f'{b:8s} ' + ' '.join(f'{c:+7.2f}' if c is not None else '    nan' for c in cols))
    return res


if __name__ == '__main__':
    uni, rows = load()
    print(f'loaded coin-hours={len(rows)} window {uni["candleStart"]}..{uni["endMs"]} (coin-hours need candles at minutes 58, 59, 00, 01; minutes without trades have no candle)')
    res = {'note': 'realised funding used as signal; prices = 1m candle closes (trade prices); bp units; adverse>0 hurts the receiver',
           'fees_bp': {'main_taker': TAKER, 'main_maker': MAKER, 'hip3': 'base x fee_mult (deployerFeeScale, growthMode)'}}
    for lab, sel in [('ALL', rows), ('MAIN perps', [r for r in rows if r['dex'] == 'main']), ('HIP-3 perps', [r for r in rows if r['dex'] != 'main']),
                     ('HIP-3 growth-mode (fee x0.2)', [r for r in rows if r['dex'] != 'main' and r['fm'] < 0.5]),
                     ('HIP-3 normal fees (fee x1.5-2)', [r for r in rows if r['dex'] != 'main' and r['fm'] >= 0.5])]:
        res[lab] = summarise(sel, lab)
        res[lab + ' event'] = event_study(sel, lab)
    # per-coin breakdown for |f| >= 3 bp
    big3 = {}
    for r in rows:
        if r['abp'] >= 3:
            big3.setdefault(r['coin'], []).append(r)
    pc = []
    for coin, rs in big3.items():
        pc.append(dict(coin=coin, n=len(rs), mean_abs_bp=round(float(np.mean([r['abp'] for r in rs])), 2), advA=round(float(np.mean([r['A'] for r in rs])), 2),
                       post=round(float(np.mean([r['post'] for r in rs if r['post'] is not None])), 2), fee_rt_taker=round(2 * TAKER * rs[0]['fm'], 2),
                       net_taker=round(float(np.mean([r['abp'] - r['A'] - 2 * TAKER * r['fm'] for r in rs])), 2),
                       prior_hour_notional_med=round(float(np.median([r['vlm'] for r in rs]))), dex=rs[0]['dex']))
    pc.sort(key=lambda d: -d['n'])
    res['per_coin_ge3bp'] = pc
    print('\nper coin, |f|>=3bp (adv = adverse drift 58->00, bp; vlm = median prior-hour traded notional $)')
    for d in pc[:40]:
        print(f"  {d['coin']:18s} n={d['n']:3d} |f|={d['mean_abs_bp']:6.2f} adv={d['advA']:+8.2f} post={d['post']:+8.2f} feeRT={d['fee_rt_taker']:5.2f} net={d['net_taker']:+8.2f} vlm=${d['prior_hour_notional_med']:,}")
    # liquidity split inside the >=3bp buckets: hourly traded notional in the prior hour
    big = [r for r in rows if r['abp'] >= 3]
    if big:
        med = float(np.median([r['vlm'] for r in big]))
        res['>=3bp liquid (prior-hour vol >= median)'] = summarise([r for r in big if r['vlm'] >= med], f'>=3bp, prior-hour notional >= median ${med:,.0f}')
        res['>=3bp illiquid'] = summarise([r for r in big if r['vlm'] < med], f'>=3bp, prior-hour notional < median')
    json.dump(res, open(OUTJ, 'w'), indent=1)
    print('\nwrote', OUTJ)
