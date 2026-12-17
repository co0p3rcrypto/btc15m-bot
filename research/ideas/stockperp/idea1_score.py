"""Score frozen Idea 1 variants V1a/V1b on test dates (> design split). python3 -I idea1_score.py"""
import json, math
import numpy as np, pandas as pd
D = '/Users/cooperthorne/Downloads/btc15m-bot/research/data/stockperp'
df = pd.read_csv(f'{D}/idea1_events_hedged.csv'); split = json.load(open(f'{D}/idea1_betas.json'))['split']
spr = {}
for l in open(f'{D}/l2_snapshots_offhours.jsonl'):
    r = json.loads(l)
    if not r.get('empty'): spr.setdefault(r['coin'], []).append(r['spread_bps'])
spr = {k: float(np.median(v)) for k, v in spr.items()}
import sys
if 'SPREADS_OPEN' in sys.argv:   # sensitivity: half pre-open spread (13:55/14:24 UTC) + half post-open spread (14:50/15:10 UTC), 17 Dec
    so = json.load(open(f'{D}/spreads_open.json')); spr = {k: 0.5 * so['pre'][k] + 0.5 * so['post'][k] for k in so['pre'] if np.isfinite(so['pre'][k]) and np.isfinite(so['post'][k])}
NONGROWTH = {'xyz:MSTR', 'xyz:STRC', 'xyz:BMNR', 'xyz:WULF'}
s = df[(df.dex == 'xyz') & ~df.base.isin(['SP500', 'XYZ100']) & (df.gapdays < 3) & df.Rh.notna() & df.beta.notna()].copy()
s['spr'] = s.coin.map(spr); s = s[s.spr.notna()]
fee = np.where(s.coin.isin(NONGROWTH), 9.0, 0.9)
s['cost'] = 2 * fee + s.spr + s.beta.abs() * (2 * 0.9 + spr.get('xyz:SP500', 0.1))
s['cost_default'] = 2 * 9.0 + s.spr + s.beta.abs() * (2 * 9.0 + spr.get('xyz:SP500', 0.1))
s['gross'] = -np.sign(s.M1h) * s.Rh
def stats(x, col):
    v = x[col].values; m = pd.Series(v).groupby(x.date.values).mean()
    return dict(n=len(v), dates=len(m), mean=float(v.mean()), t_trade=float(v.mean() / (v.std(ddof=1) / math.sqrt(len(v)))),
                t_date=float(m.mean() / (m.std(ddof=1) / math.sqrt(len(m)))), hit=float((v > 0).mean()))
out = {}
for name, thr in (('V1a', 200), ('V1b', 100)):
    for half, sel in (('design', s.date <= split), ('TEST', s.date > split)):
        x = s[sel & (s.M1h.abs() >= thr)].copy()
        x['net'] = x.gross - x.cost; x['net15'] = x.gross - 1.5 * x.cost; x['netdef'] = x.gross - x.cost_default
        r = {'net': stats(x, 'net'), 'mean_gross': float(x.gross.mean()), 'mean_cost': float(x.cost.mean()),
             'mean_net_1.5x': float(x.net15.mean()), 'mean_net_fee0.09': float(x.netdef.mean()), 't_date_fee0.09': stats(x, 'netdef')['t_date']}
        if half == 'TEST':
            n = r['net']; r['PASS'] = bool(n['n'] >= 60 and n['mean'] > 0 and n['t_date'] > 2.4 and r['mean_net_1.5x'] > 0)
            mo = x.groupby(x.date.str[:7]).net.mean().round(1).to_dict(); r['by_month'] = mo
        out[f'{name}_{half}'] = r
        print(name, half, json.dumps(r))
json.dump(out, open('/Users/cooperthorne/Downloads/btc15m-bot/research/ideas/stockperp/' + ('idea1_results_openspreads.json' if 'SPREADS_OPEN' in sys.argv else 'idea1_results.json'), 'w'), indent=1)
