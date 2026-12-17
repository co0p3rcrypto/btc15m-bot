"""Design/test helper: beta-hedged perp trade returns. Adds R_sp (xyz:SP500 perp 09:00->10:00 ET) and beta (design-half Yahoo daily vs SPY).
python3 -I idea1_hedged.py design   (prints design-half diagnostics only)"""
import sys, math, json, datetime as dt
import numpy as np, pandas as pd
from zoneinfo import ZoneInfo
D = '/Users/cooperthorne/Downloads/btc15m-bot/research/data/stockperp'; NY = ZoneInfo('America/New_York')
df = pd.read_csv(f'{D}/idea1_events.csv')
for c in ['M1h', 'E1h', 'R1h', 'G']: df[c] *= 1e4
dates = sorted(df.date.unique()); SPLIT = dates[len(dates) // 2 - 1]
sp = df[df.coin == 'xyz:SP500'].set_index('date')['R1h']; df['R_sp'] = df.date.map(sp)
def yc(sym):
    r = json.load(open(f'{D}/yahoo/1d/{sym.replace("^","_")}.json'))['chart']['result'][0]
    return pd.Series(r['indicators']['quote'][0]['close'], index=[dt.datetime.fromtimestamp(t, NY).date().isoformat() for t in r['timestamp']]).dropna()
spy = yc('SPY'); rs = np.log(spy[spy.index <= SPLIT]).diff().dropna(); betas = {}
for b in df.base.unique():
    if b in ('SP500', 'XYZ100'): continue
    try:
        c = yc(b); r_ = np.log(c[c.index <= SPLIT]).diff().dropna(); j = r_.index.intersection(rs.index)
        if len(j) > 30: betas[b] = float(np.cov(r_[j], rs[j])[0, 1] / np.var(rs[j], ddof=1))
    except Exception: pass
df['beta'] = df.base.map(betas).clip(-1, 5); df['Rh'] = df.R1h - df.beta * df.R_sp
df.to_csv(f'{D}/idea1_events_hedged.csv', index=False)
json.dump({'split': SPLIT, 'betas': betas}, open(f'{D}/idea1_betas.json', 'w'))
if sys.argv[1:] == ['design']:
    s = df[(df.dex == 'xyz') & ~df.base.isin(['SP500', 'XYZ100']) & (df.date <= SPLIT) & df.Rh.notna()].copy()
    def cl(x, g):
        m = pd.Series(np.asarray(x)).groupby(np.asarray(g)).mean(); return np.mean(x), m.mean() / (m.std(ddof=1) / math.sqrt(len(m))), len(x), len(m)
    print('design split', SPLIT, 'rows', len(s))
    print('short all (-Rh): mean %.1f t %.2f n %d dates %d' % cl(-s.Rh, s.date))
    for g in ('G1', 'G2', 'G3'):
        x = s[s.group == g]; print(f'  short {g} (-Rh): mean %.1f t %.2f n %d dates %d' % cl(-x.Rh, x.date))
    s['fadeh'] = -np.sign(s.M1h - s.beta * df.loc[s.index, 'M_sp'] * 1e4) * s.Rh; s['fadeRaw'] = -np.sign(s.M1h) * s.Rh
    for lo in (50, 100, 200):
        for wk in (0, 1, None):
            x = s[(s.M1h.abs() >= lo) & ((s.weekend == wk) if wk is not None else True)]
            print(f'fade |M|>={lo} wk={wk}: hedged-R fade %.1f t %.2f n %d d %d' % cl(x.fadeRaw, x.date), '| idio-sign fade %.1f t %.2f' % cl(x.fadeh, x.date)[:2])
    Dv = s.M1h - s.beta * s.M_sp * 1e4
    for lo in (100, 200):
        x = s[Dv.abs() >= lo]; print(f'idio |D|>={lo}: fade %.1f t %.2f n %d d %d' % cl(-np.sign(Dv[x.index]) * x.Rh, x.date))
