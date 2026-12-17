"""REST l2Book snapshots (read-only) for spread/depth cost estimates.
python3 -I l2_snapshots.py <coins.json> <out.jsonl> [iso_utc_time ...]
With no times: one round now. With times: waits for each time and takes a round (each round ~1 req/s).
Row: {t, coin, bid, ask, spread_bps, bid_n10/25/50, ask_n10/25/50 (USD notional within x bps of mid)}
"""
import json, os, sys, time, datetime as dt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hl
hl.MIN_INTERVAL = 1.0
coins = json.load(open(sys.argv[1])); out = sys.argv[2]
times = [dt.datetime.fromisoformat(s.replace('Z', '+00:00')).timestamp() for s in sys.argv[3:]] or [time.time()]


def depth(levels, mid, x):
    return round(sum(float(l['px']) * float(l['sz']) for l in levels if abs(float(l['px']) / mid - 1) * 1e4 <= x))


for T in times:
    if T - time.time() > 0:
        time.sleep(T - time.time())
    if time.time() - T > 600:
        continue        # missed this slot by >10 min (e.g. machine asleep): skip
    with open(out, 'a') as fh:
        for c in coins:
            try:
                r = hl.post({'type': 'l2Book', 'coin': c})
            except Exception as e:
                print('err', c, e, flush=True); continue
            bids, asks = r['levels']
            if not bids or not asks:
                fh.write(json.dumps({'t': r.get('time'), 'coin': c, 'empty': True}) + '\n'); continue
            b, a = float(bids[0]['px']), float(asks[0]['px']); mid = (a + b) / 2
            row = {'t': r.get('time'), 'round': T, 'coin': c, 'bid': b, 'ask': a, 'spread_bps': (a - b) / mid * 1e4}
            for x in (10, 25, 50):
                row[f'bid_n{x}'] = depth(bids, mid, x); row[f'ask_n{x}'] = depth(asks, mid, x)
            fh.write(json.dumps(row) + '\n')
    print(time.strftime('%H:%M:%S', time.gmtime()), 'round done', len(coins), 'req', hl.N_REQ[0], '429s', hl.N_429[0], flush=True)
