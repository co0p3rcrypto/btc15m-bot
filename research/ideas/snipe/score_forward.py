"""Score the pre-registered funding-snipe rules (see PREREG.md) on the live recordings.

Reads data/snipe/live/cycle_*.json.gz written by recorder.mjs. Rules and parameters are fixed in PREREG.md and
mirrored in RULES below; do not change them after scoring has started.
For each funding hour T and coin:
  predictor at T-30s: main dex -> predictedFundings HlPerp rate; HIP-3 -> metaAndAssetCtxs 'funding'
  enter the receiving side (short if predictor > 0, long if < 0) at T-30s, exit at T+30s
  funding_bp = -side * realised_rate * oracle(T) / P_entry * 1e4
  mid P&L    = funding_bp + side*(mid(T+30)/mid(T-30)-1)*1e4 - 2*fee
  book P&L   = funding_bp + side*(VWAP_exit/VWAP_entry-1)*1e4 - 2*taker_fee, VWAP from the order book at T-30s/T+30s
Usage: python3 -I score_forward.py [--from ISO] [--backfill]
"""
import json, gzip, glob, math, os, sys, time, urllib.request
import numpy as np

BASE = '/Users/cooperthorne/Downloads/btc15m-bot/research'
LIVE = os.environ.get('SNIPE_LIVE', f'{BASE}/data/snipe/live')
UNI = f'{BASE}/data/snipe/hist/universe.json'
OUTJ = os.environ.get('SNIPE_OUT', f'{BASE}/ideas/snipe/forward_result.json')
H = 3600000
TAKER, MAKER = 4.5, 1.5

# ---- frozen rule parameters (mirror of PREREG.md) ----
RULES_F = os.environ.get('SNIPE_RULES', f'{BASE}/ideas/snipe/rules.json')
RULES = json.load(open(RULES_F)) if os.path.exists(RULES_F) else None


def fee_mult_map():
    uni = json.load(open(UNI))
    m = {}
    for c in uni['coins']:
        if c['dex'] == 'main':
            m[c['coin']] = 1.0
        else:
            fs = float(c.get('feeScale') or 1.0)
            m[c['coin']] = (fs + 1 if fs < 1 else fs * 2) * (0.1 if c.get('growthMode') == 'enabled' else 1.0)
    return m


def post(body):
    """POST /info via curl (python.org build here lacks CA certs for urllib)."""
    import subprocess
    for a in range(4):
        r = subprocess.run(['curl', '-s', '-m', '20', '-X', 'POST', 'https://api.hyperliquid.xyz/info', '-H', 'Content-Type: application/json',
                            '-d', json.dumps(body)], capture_output=True, text=True)
        try:
            return json.loads(r.stdout)
        except Exception:
            time.sleep(3 * (a + 1))
    print('backfill failed', body.get('coin'), file=sys.stderr)
    return []


def vwap(levels, notional):
    """Average fill price to trade `notional` USD through `levels` [[px, sz, n], ...]; None if depth is insufficient."""
    rem, cost, qty = notional, 0.0, 0.0
    for px, sz, *_ in levels:
        take = min(rem, px * sz)
        cost += take
        qty += take / px
        rem -= take
        if rem <= 1e-9:
            return cost / qty
    return None


def book_at(rec, off, coin):
    """Best available book at offset: REST snapshot, else websocket l2Book, else bbo touch only."""
    rb = rec.get('restBooks', {}).get(str(off), {}).get(coin)
    if rb:
        return rb['bids'], rb['asks'], 'rest', rb['time']
    wb = rec.get('books', {}).get(str(off), {}).get('books', {}).get(coin)
    if wb:
        return wb['bids'], wb['asks'], 'ws_l2', wb['time']
    bb = rec.get('bbos', {}).get(str(off), {}).get('bbo', {}).get(coin)
    if bb and bb.get('b') and bb.get('a'):
        return [bb['b']], [bb['a']], 'bbo', bb['time']
    return None, None, None, None


def tick(rec, off, kind='ticks'):
    for t in rec[kind]:
        if t['off'] == off:
            return t
    return None


def realised_rate(rec, coin, T, cache):
    rows = rec.get('realised', {}).get(coin)
    if rows is None:
        key = (coin, T)
        if key not in cache:
            time.sleep(0.6)
            cache[key] = post({'type': 'fundingHistory', 'coin': coin, 'startTime': T - 60000, 'endTime': T + 600000})
        rows = cache[key]
    for r in rows:
        if T <= r['time'] < T + 60000:
            return float(r['fundingRate'])
    return None


def score(from_ms=None, backfill=True):
    fm = fee_mult_map()
    files = sorted(glob.glob(f'{LIVE}/cycle_*.json.gz'))
    cache = {}
    trades = []
    cycles = []
    for f in files:
        rec = json.loads(gzip.open(f).read())
        T = rec['T']
        if from_ms and T < from_ms:
            continue
        te, tx = tick(rec, -30), tick(rec, 30)
        ce, c0 = tick(rec, -30, 'ctxTicks'), tick(rec, 0, 'ctxTicks')
        if not (te and tx and ce):
            cycles.append(dict(T=rec['iso'], ok=False))
            continue
        cycles.append(dict(T=rec['iso'], ok=True))
        for dex, mids in te['mids'].items():
            for coin, p0 in mids.items():
                if dex == 'main':
                    pf = te['pf'].get(coin)
                    pred = pf[0] if pf else None
                else:
                    a = ce['ctx'].get(dex, {}).get(coin)
                    pred = a[0] if a else None
                if pred is None or pred == 0:
                    continue
                apred = abs(pred) * 1e4
                mult = fm.get(coin)
                if mult is None:
                    continue
                b0, a0_, src0, t0 = book_at(rec, -30, coin)
                b1, a1_, src1, t1 = book_at(rec, 30, coin)
                spread0 = None
                if b0 and a0_:
                    mid0 = (b0[0][0] + a0_[0][0]) / 2
                    spread0 = (a0_[0][0] - b0[0][0]) / mid0 * 1e4
                for rule in RULES['rules']:
                    if rule['venue'] == 'main' and dex != 'main':
                        continue
                    if rule['venue'] == 'hip3' and dex == 'main':
                        continue
                    fee_side = (TAKER if rule['fees'] == 'taker' else MAKER) * mult
                    X = max(rule.get('x_bp') or 0.0, (rule.get('x_fee_mult') or 0.0) * fee_side) + (rule.get('margin_bp') or 0.0)
                    if rule.get('spread_term'):
                        if spread0 is None:
                            continue
                        X += spread0
                    if apred < X:
                        continue
                    side = -1.0 if pred > 0 else 1.0
                    if rule.get('min_touch_usd'):
                        if not (b0 and a0_):
                            continue
                        touch = (a0_[0][0] * a0_[0][1]) if side > 0 else (b0[0][0] * b0[0][1])
                        if touch < rule['min_touch_usd']:
                            continue
                    p1 = tx['mids'].get(dex, {}).get(coin)
                    if not p1:
                        continue
                    rr = realised_rate(rec, coin, T, cache) if backfill or coin in rec.get('realised', {}) else None
                    if rr is None:
                        continue
                    orc = None
                    if c0:
                        a0c = c0['ctx'].get(dex, {}).get(coin)
                        orc = a0c[2] if a0c else None
                    fund_bp = -side * rr * ((orc / p0) if orc else 1.0) * 1e4
                    price_bp = side * (p1 / p0 - 1) * 1e4
                    pnl_mid = fund_bp + price_bp - 2 * fee_side
                    row = dict(rule=rule['name'], T=rec['iso'], coin=coin, dex=dex, pred_bp=round(pred * 1e4, 3), real_bp=round(rr * 1e4, 3), X_bp=round(X, 3),
                               side=side, fund_bp=round(fund_bp, 3), price_bp=round(price_bp, 3), fee_bp=round(2 * fee_side, 3), pnl_mid=round(pnl_mid, 3))
                    if b0 and a0_ and b1 and a1_:
                        row['spread0_bp'] = round(spread0, 3)
                        mid1 = (b1[0][0] + a1_[0][0]) / 2
                        row['spread1_bp'] = round((a1_[0][0] - b1[0][0]) / mid1 * 1e4, 3)
                        row['touch0_usd'] = round(min(b0[0][0] * b0[0][1], a0_[0][0] * a0_[0][1]), 1)
                        row['touch_recv_side_usd'] = round((a0_[0][0] * a0_[0][1]) if side > 0 else (b0[0][0] * b0[0][1]), 1)
                        row['book_src'] = f'{src0}/{src1}'
                        tk = TAKER * mult
                        for q in (1000, 10000):
                            e = vwap(a0_ if side > 0 else b0, q)
                            x = vwap(b1 if side > 0 else a1_, q)
                            row[f'pnl_book_{q}'] = None if (e is None or x is None) else round(fund_bp + side * (x / e - 1) * 1e4 - 2 * tk, 3)
                        lv = a0_ if side > 0 else b0
                        row['depth10bp_usd'] = round(sum(px * sz for px, sz, *_ in lv if abs(px / mid0 - 1) * 1e4 <= 10), 1)
                        row['depth25bp_usd'] = round(sum(px * sz for px, sz, *_ in lv if abs(px / mid0 - 1) * 1e4 <= 25), 1)
                    trades.append(row)
    return cycles, trades


def summ(vals):
    x = np.array([v for v in vals if v is not None], dtype=float)
    n = len(x)
    if n == 0:
        return dict(n=0)
    m = float(x.mean())
    sd = float(x.std(ddof=1)) if n > 1 else float('nan')
    t = m / (sd / math.sqrt(n)) if n > 1 and sd > 0 else None
    return dict(n=n, mean=round(m, 3), sd=round(sd, 3) if n > 1 else None, t=round(t, 2) if t is not None else None,
                hit=round(float((x > 0).mean()), 3), sum=round(float(x.sum()), 2), median=round(float(np.median(x)), 3))


def clustered(trades, key):
    by = {}
    for r in trades:
        if r.get(key) is not None:
            by.setdefault(r['T'], []).append(r[key])
    m = np.array([np.mean(v) for v in by.values()])
    if len(m) < 3 or m.std(ddof=1) == 0:
        return dict(hours=len(m))
    return dict(hours=len(m), mean_of_hour_means=round(float(m.mean()), 3), t=round(float(m.mean() / (m.std(ddof=1) / math.sqrt(len(m)))), 2))


if __name__ == '__main__':
    frm = None
    if '--from' in sys.argv:
        import calendar
        frm = calendar.timegm(time.strptime(sys.argv[sys.argv.index('--from') + 1], '%Y-%m-%dT%H:%M:%SZ')) * 1000
    if RULES is None:
        sys.exit('rules.json missing: write PREREG first')
    cycles, trades = score(frm)
    out = {'cycles': cycles, 'rules': RULES, 'summary': {}}
    for rule in RULES['rules']:
        rs = [r for r in trades if r['rule'] == rule['name']]
        s = {'pnl_mid': summ([r['pnl_mid'] for r in rs]), 'pnl_mid_clustered': clustered(rs, 'pnl_mid'),
             'fund_bp': summ([r['fund_bp'] for r in rs]), 'price_bp': summ([r['price_bp'] for r in rs]),
             'pnl_book_1000': summ([r.get('pnl_book_1000') for r in rs]), 'pnl_book_10000': summ([r.get('pnl_book_10000') for r in rs]),
             'spread0_bp': summ([r.get('spread0_bp') for r in rs]), 'touch0_usd': summ([r.get('touch0_usd') for r in rs]),
             'depth10bp_usd': summ([r.get('depth10bp_usd') for r in rs]),
             'pred_vs_real_sign_agree': round(float(np.mean([np.sign(r['pred_bp']) == np.sign(r['real_bp']) for r in rs])), 3) if rs else None,
             'coins': sorted(set(r['coin'] for r in rs))}
        out['summary'][rule['name']] = s
        print(f"\n== {rule['name']}: {json.dumps(s['pnl_mid'])}\n   clustered {s['pnl_mid_clustered']}\n   funding {s['fund_bp']}\n   price {s['price_bp']}\n   book$1k {s['pnl_book_1000']}\n   book$10k {s['pnl_book_10000']}\n   spread {s['spread0_bp']} touch$ {s['touch0_usd']} depth10bp$ {s['depth10bp_usd']}")
    out['trades'] = trades
    json.dump(out, open(OUTJ, 'w'), indent=1)
    print('cycles', cycles)
    print('wrote', OUTJ)
