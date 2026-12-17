"""Descriptive diagnostics on the live recordings (not part of the pre-registered score).

1. Sniper footprint: taker notional in the receiving direction minus the paying direction, per 10 s bucket around T,
   for coin-hours with |predictor at T-30s| >= MIN_BP.
2. Signed mid path from the websocket bbo feed: side * (mid(T+k)/mid(T-30s) - 1) in bp, k = -60..+60 s.
   (side = +1 long when funding < 0, -1 short when funding > 0; positive = good for the receiver)
3. Predictor accuracy: predictor at T-30s vs realised funding at T.
Usage: python3 -I forward_diag.py [--from ISO] [--min-bp 3]
"""
import json, gzip, glob, sys, calendar, time, bisect
import numpy as np

LIVE = '/Users/cooperthorne/Downloads/btc15m-bot/research/data/snipe/live'
OUT = '/Users/cooperthorne/Downloads/btc15m-bot/research/ideas/snipe/forward_diag.json'
MIN_BP = float(sys.argv[sys.argv.index('--min-bp') + 1]) if '--min-bp' in sys.argv else 3.0
FROM = calendar.timegm(time.strptime(sys.argv[sys.argv.index('--from') + 1], '%Y-%m-%dT%H:%M:%SZ')) * 1000 if '--from' in sys.argv else 0


def tick(rec, off, kind='ticks'):
    return next((t for t in rec[kind] if t['off'] == off), None)


def main():
    flow = {}  # bucket -> [recv_notional, pay_notional]
    paths = {k: [] for k in range(-60, 65, 5)}
    acc = []
    nco = 0
    for f in sorted(glob.glob(f'{LIVE}/cycle_*.json.gz')):
        rec = json.loads(gzip.open(f).read())
        T = rec['T']
        if T < FROM:
            continue
        te, ce = tick(rec, -30), tick(rec, -30, 'ctxTicks')
        if not (te and ce):
            continue
        tag = f.split('cycle_')[1].split('.')[0]
        try:
            trades = [json.loads(l) for l in gzip.open(f'{LIVE}/trades_{tag}.jsonl.gz').read().decode().split('\n') if l]
        except FileNotFoundError:
            trades = []
        try:
            bbo = json.loads(gzip.open(f'{LIVE}/bbo_{tag}.json.gz').read())
        except FileNotFoundError:
            bbo = []
        # predictors
        preds = {}
        for coin, pf in te['pf'].items():
            if pf and pf[0] is not None:
                preds[coin] = pf[0]
        for dex, m in ce['ctx'].items():
            if dex == 'main':
                continue
            for coin, a in m.items():
                preds[coin] = a[0]
        # realised where recorded
        for coin, rows in rec.get('realised', {}).items():
            r = next((float(x['fundingRate']) for x in rows if T <= x['time'] < T + 60000), None)
            if r is not None and coin in preds:
                acc.append(dict(T=rec['iso'], coin=coin, pred_bp=preds[coin] * 1e4, real_bp=r * 1e4))
        sel = {c: p for c, p in preds.items() if abs(p) * 1e4 >= MIN_BP}
        nco += len(sel)
        for tr in trades:
            p = sel.get(tr['coin'])
            if p is None or not (T - 150000 <= tr['time'] < T + 90000):
                continue
            b = int((tr['time'] - T) // 10000) * 10
            recv_dir = 'B' if p < 0 else 'A'
            x = flow.setdefault(b, [0.0, 0.0])
            x[0 if tr['side'] == recv_dir else 1] += tr['px'] * tr['sz']
        series = {}
        for c, t, bp, bs, ap, as_ in bbo:
            if c in sel and bp and ap:
                series.setdefault(c, ([], []))
                series[c][0].append(t)
                series[c][1].append((bp + ap) / 2)
        for c, (ts, ms) in series.items():
            side = -1.0 if sel[c] > 0 else 1.0
            def mid_at(t):
                i = bisect.bisect_right(ts, t) - 1
                return ms[i] if i >= 0 else None
            m0 = mid_at(T - 30000)
            if not m0:
                continue
            for k in paths:
                mk = mid_at(T + k * 1000)
                if mk:
                    paths[k].append(side * (mk / m0 - 1) * 1e4)
    print(f'coin-hours with |pred| >= {MIN_BP} bp: {nco}')
    print('\nflow (USD taker notional, receiving dir vs paying dir) by 10 s bucket rel. to T')
    fl = []
    for b in sorted(flow):
        r, p = flow[b]
        fl.append(dict(bucket_s=b, recv=round(r), pay=round(p), net=round(r - p)))
        print(f'{b:+5d}s recv={r:12,.0f} pay={p:12,.0f} net={r - p:+12,.0f}')
    print('\nsigned mid path from bbo (bp, + = good for receiver), mean over coin-hours')
    pa = []
    for k in sorted(paths):
        v = paths[k]
        if v:
            pa.append(dict(k=k, n=len(v), mean=round(float(np.mean(v)), 3), se=round(float(np.std(v, ddof=1) / np.sqrt(len(v))), 3) if len(v) > 1 else None))
            print(f'{k:+4d}s n={len(v):4d} mean={np.mean(v):+7.3f}')
    if acc:
        d = np.array([a['real_bp'] - a['pred_bp'] for a in acc])
        big = [a for a in acc if abs(a['pred_bp']) >= MIN_BP]
        print(f'\npredictor at T-30s vs realised: n={len(acc)} mean abs err {np.mean(np.abs(d)):.3f} bp; |pred|>={MIN_BP}: n={len(big)}, sign agree {np.mean([np.sign(a["pred_bp"]) == np.sign(a["real_bp"]) for a in big]) if big else None}, mean real/pred {np.mean([a["real_bp"] / a["pred_bp"] for a in big]) if big else None}')
    json.dump(dict(min_bp=MIN_BP, flow=fl, path=pa, pred_acc=acc), open(OUT, 'w'), indent=1)


if __name__ == '__main__':
    main()
