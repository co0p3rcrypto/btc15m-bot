"""Descriptive only (post-SPLIT, after PREREG scoring): ES=F 1-minute moves vs World residual."""
import json, sys
import numpy as np
sys.path.insert(0, 'research/ideas/extdata')
from features import O, N, rstd, build
es = json.load(open('research/data/extdata/es1m.json')); c = np.full(N, np.nan)
for t, v in es.items():
    i = (int(t) - O) // 60
    if 0 <= i < N: c[i] = v
le = np.log(c); er = np.diff(le, prepend=np.nan); esd = rstd(er, 120)
mids = json.load(open('research/data/extdata/mids-later.json'))
for s in (60, 300):
    ts = sorted(int(k) for k, v in mids.items() if v[f'm{s}'] is not None)
    T = np.array(ts); L = (T + s - O) // 60 - 1
    res = np.array([mids[str(t)]['up'] - mids[str(t)][f'm{s}'] for t in ts])
    rctl = build(ts, s)
    for k in (1, 5, 15):
        x = (le[L] - le[L - k]) / (esd[L] * np.sqrt(k))
        for name, xx in ((f'es{k}', x), (f'es{k}-btc', x - ((rctl['r_ctl'] if k == 15 else np.nan * x)))):
            ok = np.isfinite(xx)
            if ok.sum() < 100: continue
            r = np.corrcoef(xx[ok], res[ok])[0, 1]; tt = r * np.sqrt((ok.sum() - 2) / (1 - r * r))
            q = np.quantile(xx[ok], [.2, .8]); sp = res[ok][xx[ok] >= q[1]].mean() - res[ok][xx[ok] <= q[0]].mean()
            print(f's={s} {name:9s} n {ok.sum():5d} r {r:+.4f} t {tt:+.2f} Q5-Q1 {sp*100:+.2f} pts')

# Partial: residual on es15 and BTC r15 jointly; also weekly sign of es15 correlation
from datetime import datetime, timezone
for s in (60, 300):
    ts = sorted(int(k) for k, v in mids.items() if v[f'm{s}'] is not None)
    T = np.array(ts); L = (T + s - O) // 60 - 1
    res = np.array([mids[str(t)]['up'] - mids[str(t)][f'm{s}'] for t in ts])
    x = (le[L] - le[L - 15]) / (esd[L] * np.sqrt(15)); b = build(ts, s)['r_ctl']
    ok = np.isfinite(x) & np.isfinite(b)
    A = np.column_stack([np.ones(ok.sum()), x[ok], b[ok]]); beta, *_ = np.linalg.lstsq(A, res[ok], rcond=None)
    e = res[ok] - A @ beta; cov = np.linalg.inv(A.T @ A) * e.var()
    print(f's={s} joint: es15 beta {beta[1]*100:+.2f} pts/sd t {beta[1]/np.sqrt(cov[1,1]):+.2f} | btc r15 beta {beta[2]*100:+.2f} t {beta[2]/np.sqrt(cov[2,2]):+.2f} | corr(es15,r15) {np.corrcoef(x[ok],b[ok])[0,1]:+.2f}')
    wk = (T[ok] - 1789374600) // 604800
    print('  weekly r(es15,res):', [f'{np.corrcoef(x[ok][wk==w], res[ok][wk==w])[0,1]:+.2f}(n{(wk==w).sum()})' for w in np.unique(wk)])
