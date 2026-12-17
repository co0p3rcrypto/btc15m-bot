"""S3: short HIP-3 stock perp + long the real share (NZ broker). PREREG.md section 4.
python3 -I run_s3.py -> results_s3.json + printed summary
"""
import json, collections, datetime as dt
from zoneinfo import ZoneInfo
import numpy as np
import os as _os, sys as _sys
_sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
from lib_carry import *

P = Panel()
L = P.L
U = json.load(open(OUT + 's3_universe.json'))
TICK = set(U['stocks']) | set(U['etfs'])
S3 = [i for i, l in enumerate(L) if l['venue'] == 'H3' and l['base'] in TICK]
by_u = collections.defaultdict(list)
for i in S3:
    by_u[L[i]['base']].append(i)

# ---- history per dex
hist = collections.defaultdict(lambda: {'listings': 0, 'first': None, 'last': None, 'listing_days': 0, 'live_now': 0})
for i in S3:
    h = hist[L[i]['dex']]
    h['listings'] += 1
    h['listing_days'] += L[i]['n_active']
    h['live_now'] += (not L[i]['delisted_now'])
    h['first'] = min(h['first'] or L[i]['first'], L[i]['first'])
    h['last'] = max(h['last'] or L[i]['last'], L[i]['last'])

def first_mondays(start, end):
    out, y, mo = [], start.year, start.month
    while True:
        d = dt.date(y, mo, 1)
        d += dt.timedelta((7 - d.weekday()) % 7)
        if d > end:
            break
        if d >= start:
            out.append(d)
        mo += 1
        if mo == 13:
            y, mo = y + 1, 1
    return out

def cands(R):
    r = P.d(R)
    out = []
    for u, ids in by_u.items():
        best = None
        for i in ids:
            if not P.elig(i, r, ndays=15):
                continue
            t = P.wsum(i, r - 14, r) * 365 / 14
            if best is None or t > best[0]:
                best = (t, i)
        if best:
            out.append({'u': u, 'i': best[1], 'trail_ann': best[0]})
    return out

allR = first_mondays(dt.date(2025, 9, 1), dt.date(2026, 12, 31))
Rs = [R for R in allR if cands(R)]
# complete months only: next rebalance date must be <= last day + 1
nextR = {}
full = first_mondays(dt.date(2025, 9, 1), dt.date(2027, 2, 28))
for k, R in enumerate(full[:-1]):
    nextR[R] = full[k + 1]
Rs_c = [R for R in Rs if P.d(nextR[R]) <= P.ND]

COST = {'taker': 2 * (BROKER + TAKER['H3']), 'maker': 2 * (BROKER + MAKER['H3'])}

def positions(R, lag_days=0):
    a, b = P.d(R) + lag_days, P.d(nextR[R]) + lag_days
    rows = []
    for c in cands(R):
        if c['trail_ann'] < 0.20:
            continue
        g, k = P.realised([(c['i'], 1)], a, b)
        if k == 0:
            continue
        rows.append({'R': str(R), 'u': c['u'], 'id': L[c['i']]['id'], 'trail_ann': c['trail_ann'], 'gross': g, 'days': k,
                     'period_days': b - a})
    return rows

def monthly(rows, Rs_, cost, mult=1.0, holdover=False):
    by = collections.defaultdict(list)
    for r in rows:
        by[r['R']].append(r)
    keys = {str(R): {r['id'] for r in by.get(str(R), [])} for R in Rs_}
    out = {}
    for k, R in enumerate(Rs_):
        rs = by.get(str(R), [])
        if not rs:
            continue
        nets = []
        for r in rs:
            c = cost * mult
            if holdover:
                opened = k == 0 or r['id'] not in keys[str(Rs_[k - 1])]
                closed = k + 1 >= len(Rs_) or r['id'] not in keys[str(Rs_[k + 1])]
                c = c / 2 * (opened + closed)
            nets.append(r['gross'] - c)
        out[str(R)] = float(np.mean(nets))
    return out

res = {'history_per_dex': hist, 'n_listings': len(S3), 'n_underlyings': len(by_u),
       'rebalance_dates': [str(R) for R in Rs_c]}
n = len(Rs_c)
halves = {'design': Rs_c[:n // 2], 'later': Rs_c[n // 2:]}
rows_all = [r for R in Rs_c for r in positions(R)]
json.dump(rows_all, open(D + 'rows_s3_primary.json', 'w'), default=str)
Rs_lag = [R for R in Rs_c if P.d(nextR[R]) + 7 <= P.ND]
rows_lag = [r for R in Rs_lag for r in positions(R, lag_days=7)]
per_year = 12
for vn, kw, rr_src, Rsrc in [('primary_taker', dict(cost=COST['taker']), rows_all, Rs_c),
                             ('maker', dict(cost=COST['maker']), rows_all, Rs_c),
                             ('taker_2x', dict(cost=COST['taker'], mult=2.0), rows_all, Rs_c),
                             ('holdover_taker', dict(cost=COST['taker'], holdover=True), rows_all, Rs_c),
                             ('holdover_taker_2x', dict(cost=COST['taker'], mult=2.0, holdover=True), rows_all, Rs_c),
                             ('lag1w_taker', dict(cost=COST['taker']), rows_lag, Rs_lag)]:
    res[vn] = {}
    nn = len(Rsrc)
    for hn, Rh in (('design', Rsrc[:nn // 2]), ('later', Rsrc[nn // 2:])):
        ws = set(str(R) for R in Rh)
        rr = [r for r in rr_src if r['R'] in ws]
        s = monthly(rr, Rh, **kw)
        st = stats(list(s.values()), len(Rh), per_year, 4 / 3)
        st['positions'] = len(rr)
        if rr:
            st['flip_rate'] = float(np.mean([r['gross'] < 0 for r in rr]))
            st['mean_trail_ann_pct'] = 100 * float(np.mean([r['trail_ann'] for r in rr]))
            st['mean_real_ann_pct'] = 100 * float(np.mean([r['gross'] / max(r['days'], 1) * 365 for r in rr]))
            st['avg_positions_per_active_month'] = len(rr) / max(1, st['active_periods'])
            st['months'] = sorted(ws)
        res[vn][hn] = st
res['PASS'] = passes(res['primary_taker']['later'], res['taker_2x']['later'])

# ---- secondary: weekly marks of the primary positions (cost half at entry week, half at exit week)
wk = collections.defaultdict(list)
for r in rows_all:
    i = P.idx[r['id']]
    a = P.d(dt.date.fromisoformat(r['R']))
    b = a + r['days']
    starts = list(range(a, b, 7))
    for k, s in enumerate(starts):
        g = P.wsum(i, s, min(s + 7, b))
        c = (COST['taker'] / 2 if k == 0 else 0) + (COST['taker'] / 2 if k == len(starts) - 1 else 0)
        wk[s].append(g - c)
ws = sorted(wk)
wser = [float(np.mean(wk[s])) for s in ws]
nw = len(ws)
res['weekly_marks'] = {'design': stats(wser[:nw // 2], nw // 2, WK, 4 / 3), 'later': stats(wser[nw // 2:], nw - nw // 2, WK, 4 / 3)}

# ---- basis: HL premium (impact vs oracle) by US cash hours vs off-hours, for listings ever held
NY = ZoneInfo('America/New_York')
def cash(t):
    x = dt.datetime.fromtimestamp(t / 1000, dt.timezone.utc).astimezone(NY)
    return x.weekday() < 5 and (dt.time(9, 30) <= x.time() < dt.time(16, 0))
held = sorted({r['id'] for r in rows_all})
on, off = [], []
for hid in held:
    sym = hid.split('|')[1]
    for t, rate, prem in json.load(open(D + 'hl_api/' + sym.replace(':', '__') + '.json')):
        (on if cash(t) else off).append(prem)
q = lambda a: {k: float(v) for k, v in zip(['p1', 'p5', 'p50', 'p95', 'p99'], np.percentile(a, [1, 5, 50, 95, 99]))} if a else {}
res['basis_premium'] = {'listings': len(held), 'us_cash_hours': {**q(on), 'mean_abs_bp': 1e4 * float(np.mean(np.abs(on))) if on else None, 'n': len(on)},
                        'off_hours': {**q(off), 'mean_abs_bp': 1e4 * float(np.mean(np.abs(off))) if off else None, 'n': len(off)}}

# ---- by underlying, for the report
byu = collections.defaultdict(list)
for r in rows_all:
    byu[r['u']].append(r['gross'] - COST['taker'])
res['by_underlying'] = sorted([(u, len(v), 100 * float(np.mean(v))) for u, v in byu.items()], key=lambda x: -x[1])
json.dump(res, open(OUT + 'results_s3.json', 'w'), indent=1, default=str)

print('S3 listings', len(S3), 'underlyings', len(by_u))
for dex, h in sorted(hist.items(), key=lambda kv: kv[1]['first']):
    print(f"  {dex:5s} listings {h['listings']:3d} live {h['live_now']:3d}  {h['first']} .. {h['last']}  listing-days {h['listing_days']}")
print('rebalance dates', [str(R) for R in Rs_c], 'PASS', res['PASS'])
for vn in [k for k in res if isinstance(res[k], dict) and 'later' in res[k]]:
    for hn in ('design', 'later'):
        s = res[vn][hn]
        ex = f"  flip {100*s['flip_rate']:.0f}%  trail {s['mean_trail_ann_pct']:.0f}%/yr -> realised {s['mean_real_ann_pct']:.0f}%/yr  pos/month {s['avg_positions_per_active_month']:.1f}" if s.get('positions') else ''
        print(f"  {vn:18s} {hn:6s} {fmt(s)}{ex}")
print('basis premium', json.dumps(res['basis_premium'], indent=None))
print('by underlying (n, mean net %/month):', res['by_underlying'][:25])
