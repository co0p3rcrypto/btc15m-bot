"""Basis, liquidation-risk and capacity statistics (PREREG section 6). Descriptive only.
python3 -I risk.py prep   -> research/data/carry/basis_needed.json (coins/symbols to fetch hourly)
python3 -I risk.py        -> results_risk.json + printed summary
"""
import os, sys, json, math, collections, datetime as dt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from lib_carry import *

P = Panel()
L, IDX = P.L, P.idx
rows1 = json.load(open(D + 'rows_s1_primary.json'))
rows2 = json.load(open(D + 'rows_s2_primary.json')) if os.path.exists(D + 'rows_s2_primary.json') else []
rows3 = json.load(open(D + 'rows_s3_primary.json')) if os.path.exists(D + 'rows_s3_primary.json') else []
BASIS_START = dt.date(2026, 6, 1)          # HL keeps only the most recent 5000 hourly candles (~2026-05-26 onward)

def h1_path(l):
    v, s = l['venue'], l['sym']
    return D + {'HL': f'px/hl_{s}_1h.json', 'BN': f'px/bn_{s}_1h.json', 'BY': f'px/by_{s}_1h.json', 'OK': f'px/ok_{s}_1h.json'}[v]

if len(sys.argv) > 1 and sys.argv[1] == 'prep':
    need = {'hl': set(), 'bn': set(), 'by': set(), 'okx': set()}
    for r in rows1:
        if dt.date.fromisoformat(r['week']) >= BASIS_START:
            for lid in r['legs_ids']:
                v, s = lid.split('|')
                need[{'HL': 'hl', 'BN': 'bn', 'BY': 'by', 'OK': 'okx'}[v]].add(s)
    out = {k: sorted(v) for k, v in need.items()}
    out['start'] = int(dt.datetime(2026, 5, 25, tzinfo=dt.timezone.utc).timestamp() * 1000)
    json.dump(out, open(D + 'basis_needed.json', 'w'))
    print({k: len(v) for k, v in out.items() if k != 'start'})
    sys.exit()

def load_h1(l):
    p = h1_path(l)
    if not os.path.exists(p):
        return None
    rows = json.load(open(p))
    return {r[0] + 3600_000: r[4] for r in rows}     # close price stamped at candle end

# ---------------- basis for S1
bas, hourly_gap, net_incl = [], [], collections.defaultdict(list)
cache = {}
for r in rows1:
    M = dt.date.fromisoformat(r['week'])
    if M < BASIS_START:
        continue
    (sid, lid) = r['legs_ids']          # first leg is the short (sign +1)
    ls, ll = L[IDX[sid]], L[IDX[lid]]
    for x in (ls, ll):
        if x['id'] not in cache:
            cache[x['id']] = load_h1(x)
    ps, pl = cache[ls['id']], cache[ll['id']]
    if not ps or not pl:
        continue
    t0 = int(dt.datetime(M.year, M.month, M.day, tzinfo=dt.timezone.utc).timestamp() * 1000)
    t1 = t0 + r['days'] * 86400_000
    if t0 not in ps or t0 not in pl or t1 not in ps or t1 not in pl:
        continue
    g = lambda t: math.log((ps[t] / ls['mult']) / (pl[t] / ll['mult']))
    b = -(g(t1) - g(t0))
    bas.append(b)
    for t in range(t0, t1 + 1, 3600_000):
        if t in ps and t in pl:
            hourly_gap.append(abs(g(t)))
    net_incl[r['week']].append(r['gross'] - r['cost_taker'] + b)
q = lambda a: {k: float(v) for k, v in zip(['min', 'p5', 'p50', 'p95', 'max'], np.percentile(a, [0, 5, 50, 95, 100]))} if len(a) else {}
wk = [float(np.mean(v)) for v in net_incl.values()]
basis = {'pair_weeks': len(bas), 'basis_pnl_pct': {k: 100 * v for k, v in q(bas).items()},
         'basis_pnl_mean_pct': 100 * float(np.mean(bas)) if bas else None,
         'basis_pnl_sd_pct': 100 * float(np.std(bas, ddof=1)) if len(bas) > 1 else None,
         'abs_gap_hourly_bp': {k: 1e4 * v for k, v in q(hourly_gap).items()},
         'weekly_net_incl_basis': stats(wk, len(wk), WK, 2 / 3) if wk else {}}
# same weeks without basis, for comparison
wk0 = collections.defaultdict(list)
for r in rows1:
    if r['week'] in net_incl:
        wk0[r['week']].append(r['gross'] - r['cost_taker'])
basis['weekly_net_excl_basis_same_weeks'] = stats([float(np.mean(v)) for v in wk0.values()], len(wk0), WK, 2 / 3) if wk0 else {}

# ---------------- intraweek adverse move (liquidation risk at 3x)
def load_d1(l):
    p = px_path(l)
    return load_px(p) if p else None

def adverse(rows, both_legs):
    out, miss = [], 0
    c = {}
    for r in rows:
        M = dt.date.fromisoformat(r.get('week') or r.get('R'))
        ids = r['legs_ids'] if 'legs_ids' in r else [r['id']]
        ref = None
        for lid in ids:                      # price path: first leg with daily candles
            if lid not in c:
                c[lid] = load_d1(L[IDX[lid]])
            if c[lid]:
                ref = c[lid]
                break
        days = [M + dt.timedelta(k) for k in range(r['days'])]
        if not ref or M not in ref or not all(d in ref for d in days):
            miss += 1
            continue
        e = ref[M][1]
        up = max(ref[d][2] for d in days) / e - 1
        dn = 1 - min(ref[d][3] for d in days) / e
        out.append(max(up, dn) if both_legs else up)    # S1: either leg; S2/S3: only the short perp
    a = np.array(out)
    return {'n': len(a), 'missing_px': miss, 'share_ge_25pct': float((a >= .25).mean()) if len(a) else None,
            'share_ge_30pct': float((a >= .30).mean()) if len(a) else None,
            'p50_pct': 100 * float(np.median(a)) if len(a) else None, 'p95_pct': 100 * float(np.percentile(a, 95)) if len(a) else None,
            'max_pct': 100 * float(a.max()) if len(a) else None}

risk = {'S1': adverse(rows1, True), 'S2': adverse(rows2, False), 'S3': adverse(rows3, False)}

# ---------------- capacity (live snapshot 17 Dec 2026)
bn_oi = json.load(open(D + 'ctx/bn_oi.json')) if os.path.exists(D + 'ctx/bn_oi.json') else {}
spot_vol = {}
for r in rows2:
    pass
def leg_cap(l):
    if l['delisted_now']:
        return 0.0
    oi = l.get('oi_ntl')
    if l['venue'] == 'BN':
        oi = bn_oi.get(l['sym'], float('nan'))
    v = l.get('vol24') or 0.0
    caps = [0.01 * v]
    if oi == oi and oi is not None:
        caps.append(0.02 * oi)
    return min(caps)

def capacity(rows, weeks_back=8, key='week', legs=lambda r: r['legs_ids']):
    ws = sorted({r[key] for r in rows})[-weeks_back:]
    per_week, per_pair = [], []
    for w in ws:
        caps = []
        for r in rows:
            if r[key] != w:
                continue
            c = min(leg_cap(L[IDX[x]]) for x in legs(r))
            caps.append(c)
            per_pair.append(c)
        per_week.append((w, len(caps), sum(caps), sum(sorted(caps)[-5:])))
    a = np.array(per_pair)
    return {'weeks': ws, 'pair_cap_usd': {k: float(v) for k, v in zip(['p10', 'p50', 'p90'], np.percentile(a, [10, 50, 90]))} if len(a) else {},
            'per_week_total_usd': [(w, n, round(s), round(s5)) for w, n, s, s5 in per_week]}

cap = {'S1': capacity(rows1), 'S2': capacity(rows2, legs=lambda r: r['legs_ids']),
       'S3': capacity(rows3, weeks_back=3, key='R', legs=lambda r: [r['id']])}
out = {'basis_S1': basis, 'adverse_move': risk, 'capacity': cap,
       'notes': 'capacity per leg = min(1% of 24h notional volume, 2% of OI notional) from the 17 Dec 2026 snapshot; S2 spot leg and S3 share leg not binding (not modelled)'}
json.dump(out, open(OUT + 'results_risk.json', 'w'), indent=1, default=str)
print(json.dumps(out, indent=1, default=str)[:6000])
