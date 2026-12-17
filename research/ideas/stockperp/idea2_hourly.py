"""POST-HOC descriptive (not pre-registered): hourly cross-dex basis from 1h candle closes (last trades, so bid-ask bounce adds noise).
python3 -I idea2_hourly.py -> idea2_hourly.json
For each same-scale io|para vs xyz pair: gap g = ln(close_other/close_xyz) in bps per hour (both bars must have >= 5 trades);
mean/sd by session (US regular 09:30-16:00 ET weekdays vs other), lag-1h and lag-24h autocorrelation,
and 'overnight-to-US' convergence: gap at 21:00 ET vs gap at 11:00 ET next session (does |g| shrink?).
"""
import json, os, math, datetime as dt
import numpy as np
from zoneinfo import ZoneInfo
NY = ZoneInfo('America/New_York'); D = '/Users/cooperthorne/Downloads/btc15m-bot/research/data/stockperp'
coins = json.load(open(f'{D}/ws_coins.json'))
def load(c):
    p = f'{D}/candles/1h/{c.replace(":", "_")}.json'
    return {x['t']: (float(x['c']), int(x['n'])) for x in json.load(open(p))} if os.path.exists(p) else None
res = {}
for c in coins:
    dex, base = c.split(':')
    if dex == 'xyz' or base == 'ANTH':
        continue
    a, b = load(c), load(f'xyz:{base}')
    if not a or not b:
        continue
    ts = sorted(t for t in a if t in b and a[t][1] >= 5 and b[t][1] >= 5)
    if len(ts) < 200:
        continue
    g = {t: math.log(a[t][0] / b[t][0]) * 1e4 for t in ts}
    def sess(t):
        x = dt.datetime.fromtimestamp((t + 3600e3) / 1000, NY)   # bar close time
        return 'US' if x.weekday() < 5 and (9, 30) < (x.hour, x.minute) <= (16, 0) else 'off'
    gv = np.array([g[t] for t in ts]); S = np.array([sess(t) for t in ts])
    ac = lambda lag: float(np.corrcoef([g[t] for t in ts if t + lag in g], [g[t + lag] for t in ts if t + lag in g])[0, 1]) if sum(1 for t in ts if t + lag in g) > 50 else None
    conv = []
    for t in ts:
        x = dt.datetime.fromtimestamp((t + 3600e3) / 1000, NY)
        if x.hour == 21 and x.weekday() < 4:
            t2 = t + 14 * 3600e3
            if t2 in g:
                conv.append((g[t], g[t2]))
    cv = np.array(conv)
    res[c] = {'hours': len(ts), 'from': dt.datetime.fromtimestamp(ts[0] / 1000, dt.timezone.utc).date().isoformat(),
              'mean': float(gv.mean()), 'sd': float(gv.std()), 'abs_med': float(np.median(np.abs(gv))),
              'mean_US': float(gv[S == 'US'].mean()) if (S == 'US').any() else None, 'sd_US': float(gv[S == 'US'].std()) if (S == 'US').any() else None,
              'mean_off': float(gv[S == 'off'].mean()), 'sd_off': float(gv[S == 'off'].std()),
              'ac1h': ac(3600e3), 'ac24h': ac(86400e3),
              'n_conv': len(cv), 'absgap_21ET': float(np.abs(cv[:, 0]).mean()) if len(cv) else None,
              'absgap_11ET_next': float(np.abs(cv[:, 1]).mean()) if len(cv) else None,
              'slope_next_on_now': float(np.polyfit(cv[:, 0], cv[:, 1], 1)[0]) if len(cv) > 10 else None}
for k, v in sorted(res.items(), key=lambda kv: -kv[1]['hours']):
    print(k, {kk: (round(vv, 2) if isinstance(vv, float) else vv) for kk, vv in v.items()})
json.dump(res, open('/Users/cooperthorne/Downloads/btc15m-bot/research/ideas/stockperp/idea2_hourly.json', 'w'), indent=1)
