"""Idea 1 exploration (design half only). python3 -I idea1_explore.py <h|q> [--all-dates-ok]
  h: 1h dataset (M1h, E1h, R1h), design = dates <= median 1h date.
  q: 15m dataset (M15, E15, R15/R15b), design = dates <= median 15m date.
All t-stats are clustered by date (cross-sectional correlation at the open). Units: bps.
Main sample = xyz listings (io/para duplicates reported separately).
"""
import sys, math, json
import numpy as np, pandas as pd

D = '/Users/cooperthorne/Downloads/btc15m-bot/research/data/stockperp'
mode = sys.argv[1]
df = pd.read_csv(f'{D}/idea1_events.csv')
M, E, R = ('M1h', 'E1h', 'R1h') if mode == 'h' else ('M15', 'E15', 'R15')
df = df[df[M].notna() & df[E].notna()].copy()
for c in [M, E, R, 'G', 'M_sp', 'M_ndx', 'M15_sp', 'M15_ndx', 'M_pm', 'fund_0900', 'prem_0900', 'basis_close'] + (['R15b'] if mode == 'q' else []):
    if c in df:
        df[c] = df[c] * 1e4
dates = sorted(df['date'].unique()); split = dates[len(dates) // 2 - 1]
des = df[df['date'] <= split].copy()
print(f'mode {mode}: all dates {dates[0]}..{dates[-1]} ({len(dates)}), DESIGN <= {split} ({sum(d <= split for d in dates)} dates), rows {len(des)}')


def ols_cl(y, X, g):
    """OLS with date-clustered SEs. returns coef, se, t, n"""
    X = np.column_stack([np.ones(len(y)), X]); y = np.asarray(y, float)
    XtX = np.linalg.inv(X.T @ X); b = XtX @ X.T @ y; u = y - X @ b
    meat = np.zeros((X.shape[1], X.shape[1]))
    for gid in np.unique(g):
        m = g == gid; s = X[m].T @ u[m]; meat += np.outer(s, s)
    G = len(np.unique(g)); n, k = X.shape
    V = XtX @ meat @ XtX * (G / (G - 1)) * ((n - 1) / (n - k))
    se = np.sqrt(np.diag(V)); return b, se, b / se, n


def mean_cl(x, g):
    x = np.asarray(x, float); dm = pd.Series(x).groupby(np.asarray(g)).mean()
    return x.mean(), dm.mean() / (dm.std(ddof=1) / math.sqrt(len(dm))) if len(dm) > 2 else float('nan'), len(x), len(dm)


def block(d, label):
    if len(d) < 30:
        print(f'  [{label}] n={len(d)} too small'); return
    g = d['date'].values
    print(f'  [{label}] n={len(d)} dates={d.date.nunique()}  mean/sd bps: M {d[M].mean():.1f}/{d[M].std():.1f}  G {d.G.mean():.1f}/{d.G.std():.1f}  E {d[E].mean():.1f}/{d[E].std():.1f}  |E| med {d[E].abs().median():.1f}  R {d[R].mean():.1f}/{d[R].std():.1f}')
    b, se, t, n = ols_cl(d[E].values, d[[M]].values, g)
    print(f'     E ~ M : slope {b[1]:+.3f} (t {t[1]:+.2f})  intercept {b[0]:+.1f} (t {t[0]:+.2f})')
    rr = d[d[R].notna()]
    b2, se2, t2, n2 = ols_cl(rr[R].values, rr[[M]].values, rr['date'].values)
    print(f'     R ~ M : slope {b2[1]:+.3f} (t {t2[1]:+.2f})  intercept {b2[0]:+.1f} (t {t2[0]:+.2f})')
    # cross-sectional (demeaned by date) vs time-series (date means)
    dd = d.copy(); dd['Ed'] = dd[E] - dd.groupby('date')[E].transform('mean'); dd['Md'] = dd[M] - dd.groupby('date')[M].transform('mean')
    b3, _, t3, _ = ols_cl(dd['Ed'].values, dd[['Md']].values, g)
    dm = d.groupby('date')[[E, M]].mean()
    b4, _, t4, _ = ols_cl(dm[E].values, dm[[M]].values, np.arange(len(dm)))
    print(f'     cross-sectional E~M slope {b3[1]:+.3f} (t {t3[1]:+.2f}) | date-mean E~M slope {b4[1]:+.3f} (t {t4[1]:+.2f}, {len(dm)} dates)')


main = des[des.dex == 'xyz']
stocks = main[~main.base.isin(['SP500', 'XYZ100'])]
print('\n== xyz single names/ETFs, all groups'); block(stocks, 'all')
for wk in (0, 1):
    block(stocks[stocks.weekend == wk], 'weekend' if wk else 'weekday')
for grp in ('G1', 'G2', 'G3', 'G4'):
    block(stocks[stocks.group == grp], grp)
liq = stocks.groupby('coin').size()
print('\n== indices'); block(main[main.base.isin(['SP500', 'XYZ100'])], 'SP500+XYZ100')
print('\n== io/para duplicates'); block(des[des.dex != 'xyz'], 'io+para')

# weekend vs weekday mean E (bias) and |E|
print('\n== bias tests (stocks, clustered by date)')
for wk in (0, 1):
    s = stocks[stocks.weekend == wk]
    m, t, n, nd = mean_cl(s[E], s['date']); print(f'  weekend={wk}: mean E {m:+.1f} bps t {t:+.2f} (n {n}, dates {nd}); mean |E| {s[E].abs().mean():.1f}')
s = stocks.copy(); b, se, t, n = ols_cl(s[E].values, s[['weekend']].values, s['date'].values)
print(f'  E ~ weekend dummy: {b[1]:+.1f} bps (t {t[1]:+.2f})')
b, se, t, n = ols_cl(s[E].values, np.column_stack([s[M].values, s[M].values * s['weekend'].values]), s['date'].values)
print(f'  E ~ M + M*weekend: M {b[1]:+.3f} (t {t[1]:+.2f}), M*wk {b[2]:+.3f} (t {t[2]:+.2f})')

# funding / premium
f = stocks[stocks['prem_0900'].notna()] if 'prem_0900' in stocks else stocks.iloc[0:0]
if len(f) > 50:
    for c in ('prem_0900', 'fund_0900'):
        b, se, t, n = ols_cl(f[E].values, f[[c]].values, f['date'].values)
        b2, se2, t2, n2 = ols_cl(f[E].values, f[[M, c]].values, f['date'].values)
        print(f'  E ~ {c}: slope {b[1]:+.3f} (t {t[1]:+.2f}, n {n}); with M: M {b2[1]:+.3f} (t {t2[1]:+.2f}) {c} {b2[2]:+.3f} (t {t2[2]:+.2f})')

# index-beta fair value: D = M - beta*M_idx ; beta from design-period Yahoo daily close-to-close vs SPY
import os
def ycloses(sym):
    p = f'{D}/yahoo/1d/{sym.replace("^", "_").replace("=", "_")}.json'
    r = json.load(open(p))['chart']['result'][0]
    import datetime as dt
    from zoneinfo import ZoneInfo
    NY = ZoneInfo('America/New_York')
    return pd.Series(r['indicators']['quote'][0]['close'], index=[dt.datetime.fromtimestamp(t, NY).date().isoformat() for t in r['timestamp']]).dropna()
spy = ycloses('SPY'); spy = spy[spy.index <= split]; rs = np.log(spy).diff().dropna()
betas = {}
for b_ in stocks.base.unique():
    try:
        c = ycloses(b_); c = c[c.index <= split]; r_ = np.log(c).diff().dropna(); j = r_.index.intersection(rs.index)
        if len(j) > 30:
            betas[b_] = float(np.cov(r_[j], rs[j])[0, 1] / np.var(rs[j], ddof=1))
    except Exception:
        pass
s = stocks[stocks['M_sp'].notna()].copy(); s['beta'] = s.base.map(betas); s = s[s.beta.notna()]
idx_col = 'M_sp' if mode == 'h' else 'M15_sp'
s['FV'] = s['beta'] * s[idx_col]; s['Dv'] = s[M] - s['FV']
b, se, t, n = ols_cl(s[E].values, s[['Dv']].values, s['date'].values)
b2, se2, t2, n2 = ols_cl(s[E].values, s[['Dv', 'FV']].values, s['date'].values)
print(f'  E ~ D (=M - beta*M_sp): slope {b[1]:+.3f} (t {t[1]:+.2f}, n {n}); E ~ D + FV: D {b2[1]:+.3f} (t {t2[1]:+.2f}) FV {b2[2]:+.3f} (t {t2[2]:+.2f})')
rr = s[s[R].notna()]; b3, _, t3, _ = ols_cl(rr[R].values, rr[['Dv']].values, rr['date'].values)
print(f'  R ~ D: slope {b3[1]:+.3f} (t {t3[1]:+.2f})')
# pre-market fair value (only where Yahoo 5m prepost exists)
if 'M_pm' in stocks and stocks['M_pm'].notna().sum() > 50:
    p = stocks[stocks['M_pm'].notna()].copy(); p['PMgap'] = p['M_pm'] - p[M]
    b, se, t, n = ols_cl(p[E].values, p[['PMgap']].values, p['date'].values)
    print(f'  E ~ (premarket - perp): slope {b[1]:+.3f} (t {t[1]:+.2f}, n {n}, dates {p.date.nunique()})')
# simple trade diagnostics: fade M when |M| large, sign(-M)*R
print('\n== naive fade diagnostics (stocks): mean of -sign(M)*R by |M| bucket, bps, clustered t')
s = stocks[stocks[R].notna()].copy(); s['fade'] = -np.sign(s[M]) * s[R]; s['fadeE'] = -np.sign(s[M]) * s[E]
for lo, hi in ((0, 50), (50, 100), (100, 200), (200, 400), (400, 1e9)):
    x = s[(s[M].abs() >= lo) & (s[M].abs() < hi)]
    if len(x) > 20:
        m1, t1, n1, nd1 = mean_cl(x['fade'], x['date']); m2, t2, _, _ = mean_cl(x['fadeE'], x['date'])
        print(f'  |M| {lo}-{hi}: n {n1} dates {nd1}  fade R {m1:+.1f} (t {t1:+.2f})  fade E {m2:+.1f} (t {t2:+.2f})')
for wk in (0, 1):
    x = s[(s.weekend == wk) & (s[M].abs() >= 100)]
    if len(x) > 20:
        m1, t1, n1, nd1 = mean_cl(x['fade'], x['date']); print(f'  weekend={wk} |M|>=100: n {n1} fade R {m1:+.1f} (t {t1:+.2f})')
print('\nbetas (design):', {k: round(v, 2) for k, v in sorted(betas.items())[:60]})
