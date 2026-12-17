"""Build the daily funding panel for all venues (PREREG section 0).
python3 -I build_panel.py  ->  research/data/carry/panel.npz + panel_listings.json + cdn_validation.json

F[i, d] = sum of funding settlements of listing i stamped on UTC day d (fraction of notional paid long->short),
NaN where the listing is not active. Days run 2019-09-01 .. LAST_DAY (last complete UTC day).
"""
import json, os, re, glob, datetime as dt, collections
import numpy as np

D = '/Users/cooperthorne/Downloads/btc15m-bot/research/data/carry/'
DAY0 = dt.date(2019, 9, 1)
LAST_DAY = dt.date(2026, 12, 16)
CDN_END = dt.date(2026, 4, 2)          # CDN used through this day, API from the next day
ND = (LAST_DAY - DAY0).days + 1
ms2day = lambda ms: (dt.datetime.fromtimestamp(ms / 1000, dt.timezone.utc).date() - DAY0).days
iso2day = lambda s: (dt.date.fromisoformat(s[:10]) - DAY0).days
snap = json.load(open(D + 'ctx/snapshot.json'))

def norm(b):
    """normalised base and multiplier (units of base per contract unit)"""
    m = re.match(r'^(1000000|100000|10000|1000|100|1M)([A-Z0-9]+)$', b)
    if m and not m.group(2).isdigit():
        return m.group(2), (1_000_000 if m.group(1) == '1M' else int(m.group(1)))
    m = re.match(r'^([A-Z]+)1000$', b)
    if m:
        return m.group(1), 1000
    return b, 1

def hl_norm(name):
    if len(name) > 1 and name[0] == 'k' and name[1].isupper():
        return name[1:], 1000
    return name, 1

listings, rows = [], []          # metadata, daily arrays

def add(meta, arr):
    meta['n_active'] = int(np.isfinite(arr).sum())
    if meta['n_active'] == 0:
        return
    idx = np.where(np.isfinite(arr))[0]
    meta['first'] = str(DAY0 + dt.timedelta(int(idx[0]))); meta['last'] = str(DAY0 + dt.timedelta(int(idx[-1])))
    listings.append(meta); rows.append(arr)

def from_settlements(rows_, end_day=None, start_day=None):
    arr = np.full(ND, np.nan)
    for t, r, *_ in rows_:
        d = ms2day(t)
        if d < 0 or d >= ND: continue
        if end_day is not None and d >= end_day: continue
        if start_day is not None and d < start_day: continue
        arr[d] = (0.0 if np.isnan(arr[d]) else arr[d]) + r
    return arr

# ---------------- Hyperliquid main
cdn = json.load(open(D + 'hl/cdn_funding_rate.json'))['chart_data']
cdn_by = collections.defaultdict(dict)
for x in cdn:
    cdn_by[x['coin']][iso2day(x['time'])] = x['sum_funding'] / 365.0
hl_main = {u['name']: u for u in snap['hl']['main'][0]['universe']}
hl_ctx = dict(zip([u['name'] for u in snap['hl']['main'][0]['universe']], snap['hl']['main'][1]))
cdn_end_d = (CDN_END - DAY0).days
val = {'coin_days': 0, 'match': 0, 'mismatch': []}
for coin in hl_main:
    arr = np.full(ND, np.nan)
    for d, v in cdn_by.get(coin, {}).items():
        if 0 <= d <= cdn_end_d and v != 0.0:
            arr[d] = v
    f = D + 'hl_api/' + coin.replace(':', '__') + '.json'
    if os.path.exists(f):
        api = json.load(open(f))
        a2 = from_settlements(api)
        # validation on overlap days (CDN available, API available, both full)
        for d in range(iso2day('2026-03-27'), cdn_end_d + 1):
            if d in cdn_by.get(coin, {}) and np.isfinite(a2[d]):
                val['coin_days'] += 1
                if abs(cdn_by[coin][d] - a2[d]) <= 1e-9: val['match'] += 1
                else: val['mismatch'].append((coin, str(DAY0 + dt.timedelta(d)), cdn_by[coin][d], a2[d]))
        arr[cdn_end_d + 1:] = a2[cdn_end_d + 1:]
    base, mult = hl_norm(coin)
    c = hl_ctx.get(coin, {})
    add({'id': 'HL|' + coin, 'venue': 'HL', 'sym': coin, 'base': base, 'mult': mult,
         'delisted_now': bool(hl_main[coin].get('isDelisted')), 'mark': float(c.get('markPx') or 'nan'),
         'vol24': float(c.get('dayNtlVlm') or 0), 'oi_ntl': float(c.get('openInterest') or 0) * float(c.get('markPx') or 0)}, arr)
val['rate'] = val['match'] / max(1, val['coin_days'])
val['mismatch'] = val['mismatch'][:50]
json.dump(val, open(D + 'cdn_validation.json', 'w'), indent=1)
print('CDN validation', val['coin_days'], 'coin-days, match rate', round(val['rate'], 5))

# ---------------- HIP-3 (S3 universe only)
for dex, (meta, ctx) in snap['hl'].items():
    if dex == 'main': continue
    for u, c in zip(meta['universe'], ctx):
        f = D + 'hl_api/' + u['name'].replace(':', '__') + '.json'
        if not os.path.exists(f): continue
        arr = from_settlements(json.load(open(f)))
        add({'id': 'H3|' + u['name'], 'venue': 'H3', 'dex': dex, 'sym': u['name'], 'base': u['name'].split(':')[1], 'mult': 1,
             'delisted_now': bool(u.get('isDelisted')), 'mark': float(c.get('markPx') or 'nan'),
             'vol24': float(c.get('dayNtlVlm') or 0), 'oi_ntl': float(c.get('openInterest') or 0) * float(c.get('markPx') or 0)}, arr)

# ---------------- Binance USDT-M
bn_info = {s['symbol']: s for s in snap['bnInfo']['symbols']}
bn_prem = {x['symbol']: x for x in snap['bnPremium']}
bn_tick = {x['symbol']: x for x in snap['bnTicker']}
freeze_cut = {}
for f in sorted(glob.glob(D + 'bn/*.json')):
    sym = os.path.basename(f)[:-5]
    rs = json.load(open(f))
    if not rs: continue
    info = bn_info.get(sym)
    end_day = None
    if info and info['status'] != 'TRADING':
        end_day = ms2day(info['deliveryDate'])
    # frozen mark price at the tail = delisted (Binance keeps publishing default rows); cut at first frozen row
    mp = [r[2] for r in rs]
    if mp[-1] is not None:
        k = len(rs) - 1
        while k > 0 and mp[k - 1] == mp[-1]: k -= 1
        if len(rs) - k >= 9:                      # >= 3 days of identical mark price
            fd = ms2day(rs[k][0]); freeze_cut[sym] = str(DAY0 + dt.timedelta(fd))
            end_day = fd if end_day is None else min(end_day, fd)
    arr = from_settlements(rs, end_day=end_day)
    b = info['baseAsset'] if info else sym[:-4]
    base, mult = norm(b)
    t = bn_tick.get(sym, {}); p = bn_prem.get(sym, {})
    add({'id': 'BN|' + sym, 'venue': 'BN', 'sym': sym, 'base': base, 'mult': mult,
         'delisted_now': not (info and info['status'] == 'TRADING'), 'mark': float(p.get('markPrice') or 'nan'),
         'vol24': float(t.get('quoteVolume') or 0), 'oi_ntl': float('nan'),
         'freeze_cut': freeze_cut.get(sym)}, arr)

# ---------------- Bybit linear USDT
by_info = {s['symbol']: s for s in snap['byInstr']}
by_tick = {x['symbol']: x for x in snap['byTickers']}
for f in sorted(glob.glob(D + 'by/*.json')):
    sym = os.path.basename(f)[:-5]
    rs = json.load(open(f))
    if not rs: continue
    info = by_info.get(sym)
    b = info['baseCoin'] if info else sym[:-4]
    base, mult = norm(b)
    t = by_tick.get(sym, {})
    add({'id': 'BY|' + sym, 'venue': 'BY', 'sym': sym, 'base': base, 'mult': mult, 'delisted_now': info is None,
         'mark': float(t.get('markPrice') or 'nan'), 'vol24': float(t.get('turnover24h') or 0),
         'oi_ntl': float(t.get('openInterestValue') or 'nan')}, from_settlements(rs))

# ---------------- OKX USDT swaps
okx_t = {x['instId']: x for x in snap['okxTickers']}
okx_oi = {x['instId']: x for x in snap['okxOI']}
for f in sorted(glob.glob(D + 'okx/*.json')):
    sym = os.path.basename(f)[:-5]
    rs = json.load(open(f))
    if not rs: continue
    t = okx_t.get(sym, {}); o = okx_oi.get(sym, {})
    last = float(t.get('last') or 'nan')
    add({'id': 'OK|' + sym, 'venue': 'OK', 'sym': sym, 'base': sym.split('-')[0], 'mult': 1, 'delisted_now': False,
         'mark': last, 'vol24': float(t.get('volCcy24h') or 0) * (last if last == last else 0),
         'oi_ntl': float(o.get('oiUsd') or 'nan')}, from_settlements(rs))

F = np.vstack(rows)
np.savez_compressed(D + 'panel.npz', F=F)
json.dump({'day0': str(DAY0), 'last_day': str(LAST_DAY), 'listings': listings}, open(D + 'panel_listings.json', 'w'))
cnt = collections.Counter(l['venue'] for l in listings)
print('listings', dict(cnt), 'days', ND, 'binance frozen-tail cuts', len(freeze_cut))
