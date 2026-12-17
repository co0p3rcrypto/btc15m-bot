"""Yahoo chart API (public, read-only): daily 1y and 5m 60d (with pre/post market) bars. Resumable.
python3 -I fetch_yahoo.py <symbols comma-list> [kinds=1d,5m,1h]
-> research/data/stockperp/yahoo/<kind>/<sym>.json  (raw chart result)
"""
import json, os, sys, time, ssl, urllib.request, urllib.parse, urllib.error
import certifi
CTX = ssl.create_default_context(cafile=certifi.where())
D = '/Users/cooperthorne/Downloads/btc15m-bot/research/data/stockperp/yahoo'
Q = {'1d': 'interval=1d&range=1y', '5m': 'interval=5m&range=60d&includePrePost=true', '1h': 'interval=1h&range=730d&includePrePost=true'}
syms = sys.argv[1].split(',')
kinds = (sys.argv[2] if len(sys.argv) > 2 else '1d,5m').split(',')


def get(sym, kind):
    u = f'https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}?{Q[kind]}'
    for a in range(4):
        try:
            req = urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req, timeout=30, context=CTX) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return {'error': 404}
            print(f'  {sym} {kind} HTTP {e.code}, retry', flush=True)
            time.sleep(10 * (a + 1))
        except Exception as e:
            print(f'  {sym} {kind} {type(e).__name__} {e}, retry', flush=True)
            time.sleep(10 * (a + 1))
    return {'error': 'failed'}


for kind in kinds:
    os.makedirs(f'{D}/{kind}', exist_ok=True)
    for s in syms:
        p = f'{D}/{kind}/{s.replace("^", "_").replace("=", "_")}.json'
        if os.path.exists(p):
            continue
        j = get(s, kind)
        json.dump(j, open(p, 'w'))
        res = (j.get('chart') or {}).get('result') if isinstance(j, dict) else None
        if res:
            m = res[0]['meta']; n = len(res[0].get('timestamp') or [])
            print(f"{kind} {s}: n={n} {m.get('instrumentType')} {m.get('exchangeName')} last={m.get('regularMarketPrice')} name={m.get('shortName') or m.get('longName')}", flush=True)
        else:
            print(f'{kind} {s}: NO DATA {str(j)[:120]}', flush=True)
        time.sleep(1.5)
