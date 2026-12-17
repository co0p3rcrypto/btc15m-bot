"""Idea 1 history: Hyperliquid candles (1h, 15m; most recent 5000 each) and fundingHistory for a coin list. Resumable.
python3 -I fetch_hl_hist.py <coins.json> [intervals=1h,15m] [funding=1]
Writes research/data/stockperp/candles/<interval>/<coin>.json and research/data/stockperp/funding/<coin>.json
Pacing: heavy requests (weight ~20 + items/60) spaced by HEAVY_GAP seconds (default 12 s -> ~500 weight/min max).
"""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hl

D = '/Users/cooperthorne/Downloads/btc15m-bot/research/data/stockperp'
HEAVY_GAP = float(os.environ.get('HEAVY_GAP', '12'))
coins = json.load(open(sys.argv[1]))
intervals = (sys.argv[2] if len(sys.argv) > 2 else '1h,15m').split(',')
do_funding = (sys.argv[3] if len(sys.argv) > 3 else '1') == '1'
MS = {'1m': 60e3, '5m': 300e3, '15m': 900e3, '1h': 3600e3}
now = int(time.time() * 1000)
for itv in intervals:
    os.makedirs(f'{D}/candles/{itv}', exist_ok=True)
    for c in coins:
        p = f'{D}/candles/{itv}/{c.replace(":", "_")}.json'
        if os.path.exists(p):
            continue
        r = hl.post({'type': 'candleSnapshot', 'req': {'coin': c, 'interval': itv, 'startTime': int(now - 5000 * MS[itv]), 'endTime': now}}, extra_gap=HEAVY_GAP)
        json.dump(r, open(p, 'w'))
        first = time.strftime('%Y-%m-%d', time.gmtime(r[0]['t'] / 1000)) if r else None
        print(f'{itv} {c}: {len(r)} candles from {first}  (req {hl.N_REQ[0]}, 429s {hl.N_429[0]})', flush=True)
if do_funding:
    os.makedirs(f'{D}/funding', exist_ok=True)
    start0 = int(now - 5000 * 3600e3)
    for c in coins:
        p = f'{D}/funding/{c.replace(":", "_")}.json'
        if os.path.exists(p):
            continue
        out, t = [], start0
        for _ in range(15):
            r = hl.post({'type': 'fundingHistory', 'coin': c, 'startTime': t}, extra_gap=HEAVY_GAP * 0.4)
            if not r:
                break
            out += r
            last = r[-1]['time']
            if last <= t or len(r) < 500:
                break
            t = last + 1
        json.dump(out, open(p, 'w'))
        print(f'funding {c}: {len(out)} rows  (req {hl.N_REQ[0]}, 429s {hl.N_429[0]})', flush=True)
print('DONE requests', hl.N_REQ[0], '429s', hl.N_429[0], flush=True)
