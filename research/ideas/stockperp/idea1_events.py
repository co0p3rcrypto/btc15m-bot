"""Idea 1 event table: one row per (perp, US trading date) around the official 09:30 ET open.
python3 -I idea1_events.py -> research/data/stockperp/idea1_events.csv
Definitions (ET via zoneinfo America/New_York, so DST is handled):
  C_prev = official previous close (Yahoo daily close; SPY/QQQ for the SP500/XYZ100 index perps, see below)
  O      = official open (Yahoo daily open)
  1h candles : P_0900 = close of the 08:00-09:00 ET bar (last hourly bar fully before the open), P_1000 = close of 09:00-10:00 bar
  15m candles: P_0930 = close of 09:15-09:30 ET bar (last 15m bar fully before the open), P_0945, P_1000
  M1h = ln(P_0900/C_prev), M15 = ln(P_0930/C_prev), G = ln(O/C_prev), E1h = G - M1h, E15 = G - M15
  R1h = ln(P_1000/P_0900)  (perp trade return, enter last bar before open, exit first full bar after: open+30m)
  R15 = ln(P_0945/P_0930), R15b = ln(P_1000/P_0930)
  Index perps: Yahoo index opens are partly stale (unopened members at prior close), so for SP500/XYZ100
  G = ln(SPY|QQQ open / SPY|QQQ prev close) and M uses the perp's own price at the official close (P_close) as C_prev.
  For stocks, P_close (perp at 16:00 ET, 13:00 on early-close days) is used only for the scale check:
  rows with |ln(P_close/C_prev)| > 3% are dropped (splits / wrong ticker / bad data).
Also: weekend flag (>= 3 calendar days since previous session), funding rate + premium for the hour ending 09:00 ET (fundingHistory),
  index move of xyz:SP500 and xyz:XYZ100 perps over the same window (M_sp, M_ndx), and Yahoo pre-market last price before 09:30 (5m prepost bars).
"""
import json, os, math, csv, datetime as dt
from zoneinfo import ZoneInfo
NY = ZoneInfo('America/New_York'); UTC = dt.timezone.utc
D = '/Users/cooperthorne/Downloads/btc15m-bot/research/data/stockperp'
EARLY = {dt.date(2026, 11, 27): (13, 0), dt.date(2026, 12, 24): (13, 0), dt.date(2026, 7, 2): None}


def ny_ms(d, h, m):
    return int(dt.datetime(d.year, d.month, d.day, h, m, tzinfo=NY).timestamp() * 1000)


def load_yahoo(sym, kind='1d'):
    p = f'{D}/yahoo/{kind}/{sym.replace("^", "_").replace("=", "_")}.json'
    if not os.path.exists(p):
        return None
    try:
        r = json.load(open(p))['chart']['result'][0]
    except Exception:
        return None
    q = r['indicators']['quote'][0]; out = {}
    for i, t in enumerate(r.get('timestamp') or []):
        out[t] = {k: q[k][i] for k in ('open', 'high', 'low', 'close')}
    return out, r['meta']


def daily(sym):
    y = load_yahoo(sym)
    if not y:
        return None
    rows, meta = y
    days = []
    for t, v in sorted(rows.items()):
        d = dt.datetime.fromtimestamp(t, NY).date()
        days.append((d, v['open'], v['close']))
    # fill missing last close with regularMarketPrice only if that bar's date equals regularMarketTime date
    if days and days[-1][2] is None and meta.get('regularMarketTime'):
        if dt.datetime.fromtimestamp(meta['regularMarketTime'], NY).date() == days[-1][0]:
            d, o, _ = days[-1]; days[-1] = (d, o, meta.get('regularMarketPrice'))
    return days


def candles(coin, itv):
    p = f'{D}/candles/{itv}/{coin.replace(":", "_")}.json'
    if not os.path.exists(p):
        return None
    return {c['t']: c for c in json.load(open(p))}


def close_at(cd, end_ms, itv_ms):
    """close of the bar that ends exactly at end_ms (bar open = end_ms - itv_ms)."""
    c = cd.get(end_ms - itv_ms) if cd else None
    return float(c['c']) if c else None


def bar_n(cd, end_ms, itv_ms):
    c = cd.get(end_ms - itv_ms) if cd else None
    return int(c['n']) if c else None


def funding(coin):
    p = f'{D}/funding/{coin.replace(":", "_")}.json'
    if not os.path.exists(p):
        return {}
    return {int(x['time'] // 3600000 * 3600000): (float(x['fundingRate']), float(x['premium'])) for x in json.load(open(p))}


def premarket(sym):
    """last Yahoo 5m prepost bar close before 09:30 ET each date, only if that bar starts at or after 09:00 ET."""
    y = load_yahoo(sym, '5m')
    if not y:
        return {}
    rows, _ = y; out = {}
    for t, v in sorted(rows.items()):
        x = dt.datetime.fromtimestamp(t, NY)
        if v['close'] is not None and (x.hour, x.minute) >= (9, 0) and (x.hour, x.minute) < (9, 30):
            out[x.date()] = v['close']      # sorted -> keeps the latest pre-open bar
    return out


uni = json.load(open(f'{D}/universe.json'))
H, Q = 3600000, 900000
c1_sp, c1_ndx = candles('xyz:SP500', '1h'), candles('xyz:XYZ100', '1h')
c15_sp, c15_ndx = candles('xyz:SP500', '15m'), candles('xyz:XYZ100', '15m')
rows = []; dropped = {}
for u in uni:
    coin = u['coin']; c1 = candles(coin, '1h'); c15 = candles(coin, '15m')
    if not c1:
        continue
    is_idx = u['base'] in ('SP500', 'XYZ100')
    dy = daily(u['gsym']); dref = daily(u['ysym']) if is_idx else dy
    if not dy:
        continue
    fund = funding(coin); pre = premarket(u['gsym']) if not is_idx else {}
    refclose = {d: c for d, o, c in dref} if dref else {}
    for k in range(1, len(dy)):
        d, O, _ = dy[k]; dp, _, Cp = dy[k - 1]
        if O is None or Cp is None:
            continue
        eh = EARLY.get(dp); ch, cm = (eh if eh else (16, 0))
        t_close = ny_ms(dp, ch, cm)
        t0900, t0930, t0945, t1000 = ny_ms(d, 9, 0), ny_ms(d, 9, 30), ny_ms(d, 9, 45), ny_ms(d, 10, 0)
        if t_close % H:      # only full-hour closes usable with 1h bars
            Pclose = close_at(c15, t_close, Q)
        else:
            Pclose = close_at(c1, t_close, H)
        P0900, P1000 = close_at(c1, t0900, H), close_at(c1, t1000, H)
        if Pclose is None or P0900 is None:
            continue
        ref = refclose.get(dp) if is_idx else Cp
        if ref is None or abs(math.log(Pclose / ref)) > 0.03:
            dropped[coin] = dropped.get(coin, 0) + 1
            continue
        base_close = Pclose if is_idx else Cp
        G = math.log(O / Cp)
        r = {'coin': coin, 'dex': u['dex'], 'base': u['base'], 'group': u['group'], 'date': d.isoformat(), 'dow': d.weekday(),
             'gapdays': (d - dp).days, 'weekend': int((d - dp).days >= 3), 'C_prev': Cp, 'O': O, 'P_close': Pclose, 'P_0900': P0900, 'P_1000': P1000,
             'basis_close': math.log(Pclose / ref), 'G': G, 'M1h': math.log(P0900 / base_close), 'n_0900': bar_n(c1, t0900, H)}
        r['E1h'] = G - r['M1h']
        r['R1h'] = math.log(P1000 / P0900) if P1000 else None
        P0930, P0945, P1000q = close_at(c15, t0930, Q), close_at(c15, t0945, Q), close_at(c15, t1000, Q)
        if P0930:
            r.update({'P_0930': P0930, 'M15': math.log(P0930 / base_close), 'E15': G - math.log(P0930 / base_close),
                      'R15': math.log(P0945 / P0930) if P0945 else None, 'R15b': math.log(P1000q / P0930) if P1000q else None, 'n_0930': bar_n(c15, t0930, Q)})
        f = fund.get(t0900)
        if f:
            r['fund_0900'], r['prem_0900'] = f
        # index perps over the same window (their own close as base)
        for nm, c1i, c15i in (('sp', c1_sp, c15_sp), ('ndx', c1_ndx, c15_ndx)):
            a, b = close_at(c1i, t_close, H) if t_close % H == 0 else close_at(c15i, t_close, Q), close_at(c1i, t0900, H)
            if a and b:
                r[f'M_{nm}'] = math.log(b / a)
            b15 = close_at(c15i, t0930, Q)
            if a and b15:
                r[f'M15_{nm}'] = math.log(b15 / a)
        if d in pre:
            r['pm_0925'] = pre[d]; r['M_pm'] = math.log(pre[d] / Cp)
        rows.append(r)
cols = sorted({k for r in rows for k in r}, key=lambda k: (k not in ('coin', 'dex', 'base', 'group', 'date'), k))
with open(f'{D}/idea1_events.csv', 'w', newline='') as fh:
    w = csv.DictWriter(fh, fieldnames=cols); w.writeheader(); w.writerows(rows)
print('rows', len(rows), 'coins', len({r['coin'] for r in rows}), 'dates', len({r['date'] for r in rows}),
      'range', min(r['date'] for r in rows), max(r['date'] for r in rows))
print('rows with 15m', sum(1 for r in rows if 'M15' in r), 'with funding', sum(1 for r in rows if 'fund_0900' in r), 'with premarket', sum(1 for r in rows if 'M_pm' in r))
print('dropped (scale check) top:', sorted(dropped.items(), key=lambda x: -x[1])[:15])
