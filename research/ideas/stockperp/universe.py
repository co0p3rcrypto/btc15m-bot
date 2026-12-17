"""Idea 1 universe: live xyz/io/para perps whose base is a US-listed stock/ETF/index on Yahoo at the same price scale.
python3 -I universe.py -> research/data/stockperp/universe.json
Coarse scale check: perp mark (snapshot ~21:05 ET 16 Dec, during a large overnight semis move) / Yahoo last close in [0.65, 1.5];
  a strict per-date check (perp at official close vs Yahoo close within 3%) is applied in the analysis.
Session groups (trade.xyz Specification Index, docs.trade.xyz, read 17 Dec 2026):
  G2 regular-hours-only external pricing; G3 23/5 (daily 20:00-21:00 ET internal); G4 16/5 (04:00-20:00 ET external);
  G1 24/5 (Sun 20:05 ET - Fri 20:00 ET external) = default for other US equities (assumed where not listed in the excerpt).
"""
import json, os
D = '/Users/cooperthorne/Downloads/btc15m-bot/research/data/stockperp'
G2 = set('DKNG BX ZM EBAY BB BOT SHAZ NCLD BIRD ICE'.split())
G3 = set('USAR SOXL SOXS KORU QNT PURRDAT'.split())
G4 = set('LYTE TWST WULF'.split())
live = json.load(open(f'{D}/discovery/live_xyz_io_para.json'))['live']
US_EX = {'NMS', 'NGM', 'NCM', 'NYQ', 'PCX', 'BTS', 'ASE', 'NIM', 'SNP', 'NAS', 'NYS', 'CXI', 'OPR'}


def ymeta(sym):
    p = f'{D}/yahoo/1d/{sym.replace("^", "_").replace("=", "_")}.json'
    if not os.path.exists(p):
        return None
    j = json.load(open(p))
    try:
        r = j['chart']['result'][0]
    except Exception:
        return None
    closes = [c for c in r['indicators']['quote'][0]['close'] if c is not None]
    return {'type': r['meta'].get('instrumentType'), 'ex': r['meta'].get('exchangeName'), 'last': closes[-1] if closes else None,
            'name': r['meta'].get('shortName') or r['meta'].get('longName'), 'n': len(closes)}


rows, rejected = [], []
for coin, v in sorted(live.items(), key=lambda kv: -kv[1]['vol']):
    b = v['base']
    cands = {'SP500': ['^GSPC'], 'XYZ100': ['^NDX']}.get(b, [b])
    ok = None
    for s in cands:
        m = ymeta(s)
        if not m or not m['last']:
            continue
        ratio = v['mark'] / m['last']
        if m['ex'] in US_EX or m['type'] == 'INDEX':
            if 0.65 <= ratio <= 1.5:
                ok = (s, m, ratio)
                break
            rejected.append((coin, s, m['type'], m['ex'], round(ratio, 3), m['name']))
    if ok:
        s, m, ratio = ok
        trade_sym = {'^GSPC': 'SPY', '^NDX': 'QQQ'}.get(s, s)   # open/close source for G (index open prints are stale)
        grp = 'G2' if b in G2 else 'G3' if b in G3 else 'G4' if b in G4 else 'G1'
        rows.append({'coin': coin, 'dex': v['dex'], 'base': b, 'ysym': s, 'gsym': trade_sym, 'type': m['type'], 'ex': m['ex'],
                     'name': m['name'], 'ratio': round(ratio, 4), 'vol24': round(v['vol']), 'oi': round(v['oi']), 'maxLev': v['lev'],
                     'group': grp if v['dex'] == 'xyz' else 'n/a'})
json.dump(rows, open(f'{D}/universe.json', 'w'), indent=0)
print('universe', len(rows), 'by dex', {d: sum(1 for r in rows if r['dex'] == d) for d in ['xyz', 'io', 'para']})
print('xyz groups', {g: [r['base'] for r in rows if r['dex'] == 'xyz' and r['group'] == g] for g in ['G2', 'G3', 'G4']})
print('rejected (scale/exchange mismatch):', rejected)
