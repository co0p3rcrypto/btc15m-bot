"""Descriptive LATER-period diagnostics, run only after PREREG.md scoring. Feature vs residual = 1[up] - World YES mid at second s.
For volatility-type features also vs favourite residual = (up - m) * sign(m - .5).
python3 research/ideas/extdata/explore.py  -> research/ideas/extdata/explore-later.json
"""
import json, sys
import numpy as np
sys.path.insert(0, 'research/ideas/extdata')
from features import build

SPLIT = 1789374600
mids = json.load(open('research/data/extdata/mids-later.json'))
assert min(int(k) for k in mids) >= SPLIT
NONDIR = {'ivrv30', 'ivrv1d', 'ddvol5', 'ddvol15', 'ddvol60', 'dvol_lvl', 'doi15', 'doi60'}

def stat(x, y):
    ok = np.isfinite(x) & np.isfinite(y)
    x, y = x[ok], y[ok]
    if len(x) < 200: return None
    r = np.corrcoef(x, y)[0, 1]; t = r * np.sqrt((len(x) - 2) / (1 - r * r))
    q = np.quantile(x, [.2, .8]); lo, hi = y[x <= q[0]], y[x >= q[1]]
    qs = [float(y[(x >= a) & (x <= b)].mean() * 100) for a, b in zip(np.quantile(x, [0, .2, .4, .6, .8]), np.quantile(x, [.2, .4, .6, .8, 1]))]
    se = np.sqrt(lo.var() / len(lo) + hi.var() / len(hi))
    return {'n': int(len(x)), 'r': round(float(r), 4), 't': round(float(t), 2), 'q_pts': [round(v, 2) for v in qs],
            'spread_pts': round(float((hi.mean() - lo.mean()) * 100), 2), 'spread_se': round(float(se * 100), 2)}

out = {}
for s in (60, 300):
    ts = sorted(int(k) for k, v in mids.items() if v[f'm{s}'] is not None)
    m = np.array([mids[str(t)][f'm{s}'] for t in ts]); up = np.array([mids[str(t)]['up'] for t in ts], float)
    res = up - m; fav = res * np.sign(m - .5)
    F = build(ts, s)
    out[s] = {}
    print(f'\n== s={s}  windows {len(ts)}  mean residual {res.mean()*100:+.2f} pts')
    print(f"{'feature':20s} {'n':>5s} {'r':>7s} {'t':>6s}  quintile mean residual (pts)               Q5-Q1 (se)")
    for k, x in F.items():
        a = stat(x, res)
        if not a: print(f'{k:20s} insufficient'); continue
        out[s][k] = {'res': a}
        line = f"{k:20s} {a['n']:5d} {a['r']:+.4f} {a['t']:+6.2f}  {' '.join(f'{v:+6.2f}' for v in a['q_pts'])}   {a['spread_pts']:+6.2f} ({a['spread_se']:.2f})"
        if k in NONDIR:
            b = stat(x, fav); out[s][k]['fav'] = b
            line += f"   | fav r {b['r']:+.4f} t {b['t']:+.2f} Q5-Q1 {b['spread_pts']:+.2f}"
        print(line)
json.dump(out, open('research/ideas/extdata/explore-later.json', 'w'), indent=1)
