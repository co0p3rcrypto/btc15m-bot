"""Discovery: list perp dexes and every listing with live ctx (mark, oracle, funding, premium, volume, OI).
python3 -I discover.py  -> research/data/stockperp/discovery/*.json
"""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hl

OUT = '/Users/cooperthorne/Downloads/btc15m-bot/research/data/stockperp/discovery'
os.makedirs(OUT, exist_ok=True)
ts = int(time.time())
dexs = hl.post({'type': 'perpDexs'})
json.dump(dexs, open(f'{OUT}/perpDexs.json', 'w'), indent=1)
names = [''] + [d['name'] for d in dexs if d]
allrows = []
for dex in names:
    r = hl.post({'type': 'metaAndAssetCtxs', 'dex': dex})
    json.dump(r, open(f'{OUT}/metaAndAssetCtxs_{dex or "main"}.json', 'w'))
    meta, ctxs = r
    for i, u in enumerate(meta['universe']):
        c = ctxs[i] if i < len(ctxs) else {}
        allrows.append({'dex': dex or 'main', 'coin': u['name'], 'delisted': u.get('isDelisted', False),
                        'szDecimals': u.get('szDecimals'), 'maxLev': u.get('maxLeverage'),
                        'mark': c.get('markPx'), 'oracle': c.get('oraclePx'), 'mid': c.get('midPx'),
                        'impact': c.get('impactPxs'), 'funding': c.get('funding'), 'premium': c.get('premium'),
                        'vol24': c.get('dayNtlVlm'), 'oi': c.get('openInterest'), 'prevDay': c.get('prevDayPx'),
                        'extra_meta_keys': sorted(set(u) - {'name', 'szDecimals', 'maxLeverage', 'isDelisted', 'marginTableId', 'onlyIsolated'}),
                        'meta_top_keys': sorted(meta.keys())})
json.dump({'ts': ts, 'rows': allrows}, open(f'{OUT}/listings.json', 'w'), indent=0)
print('dexes:', names)
for d in dexs:
    if d:
        print({k: (v if not isinstance(v, list) or len(v) < 6 else f'list[{len(v)}]') for k, v in d.items()})
print('requests', hl.N_REQ[0], '429s', hl.N_429[0])
