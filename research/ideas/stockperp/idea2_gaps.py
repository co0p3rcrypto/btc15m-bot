"""Idea 2: cross-dex basis on Hyperliquid HIP-3 stock perps, from ws_record.mjs recordings.
python3 -I idea2_gaps.py <recording.jsonl> <from_min> <to_min> [--sim theta_bps exit_bps maxhold_s fee_bps_per_side] [--json out.json]
  from_min/to_min: window in minutes after the recording start (e.g. 0 30 = exploration window).
Builds a 1-second grid per coin from bbo updates (forward-filled, server time), then for each same-scale pair:
  mid gap g = ln(midA/midB) [bps]; executable edges eAB = ln(bidA/askB), eBA = ln(bidB/askA) [bps];
  AR(1) half-life of g at 1 s; share of seconds with an executable cross > fees.
Simulation (--sim): enter when max(eAB,eBA) > theta (sell rich leg at bid, buy cheap leg at ask); exit when the
  reverse cross cost ln(askRich/bidCheap) <= exit_bps, or after maxhold_s (exit at then-current bid/ask), or at window end.
  net = entry_edge - exit_cost - 4*fee (+ funding if an hour boundary is crossed). One open position per pair.
"""
import json, sys, math, collections
import numpy as np

path, f0, f1 = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
sim = None
MAXSPR = float(sys.argv[sys.argv.index('--maxspr') + 1]) if '--maxspr' in sys.argv else 1e9   # trade only pairs whose legs both have median spread <= this (bps)
DEV = '--dev' in sys.argv      # family B: theta applies to g - trailing-300s-mean(g); exit when g crosses back through that mean (+exit_bps)
if '--sim' in sys.argv:
    i = sys.argv.index('--sim'); sim = tuple(float(x) for x in sys.argv[i + 1:i + 5])
outjson = sys.argv[sys.argv.index('--json') + 1] if '--json' in sys.argv else None

start = None; bbo = collections.defaultdict(list); ctx = collections.defaultdict(list); trades = collections.defaultdict(list); books = collections.defaultdict(list)
closes = 0
for line in open(path):
    try:
        x = json.loads(line)
    except Exception:
        continue
    k = x['k']
    if k == 'start':
        start = x['t']; coins = x['coins']; continue
    if k == 'b' and x['bp'] and x['ap']:
        bbo[x['c']].append((x['st'], x['bp'], x['ap'], x['bs'], x['as']))
    elif k == 'x':
        ctx[x['c']].append((x['t'], x['f'], x['orc'], x['mark']))
    elif k == 't':
        trades[x['c']].append((x['st'], x['p'], x['z']))
    elif k == 'l':
        books[x['c']].append((x['t'], x['bid'], x['ask']))
    elif k == 'close':
        closes += 1
T0 = start + f0 * 60e3; T1 = start + f1 * 60e3
grid = np.arange(math.ceil(T0 / 1000), math.floor(T1 / 1000))   # epoch seconds


def ffill(coin):
    a = bbo.get(coin, [])
    if not a:
        return None
    a.sort()
    ts = np.array([r[0] / 1000 for r in a]); bp = np.array([r[1] for r in a]); ap = np.array([r[2] for r in a])
    bs = np.array([r[3] or 0 for r in a]); asz = np.array([r[4] or 0 for r in a])
    idx = np.searchsorted(ts, grid, side='right') - 1
    ok = idx >= 0
    out = {k: np.full(len(grid), np.nan) for k in ['bp', 'ap', 'bs', 'as']}
    out['bp'][ok] = bp[idx[ok]]; out['ap'][ok] = ap[idx[ok]]; out['bs'][ok] = bs[idx[ok]]; out['as'][ok] = asz[idx[ok]]
    out['bad'] = ~ok | (out['bp'] >= out['ap'])          # locked/crossed own book or no quote yet
    return out


G = {c: ffill(c) for c in coins}
by = collections.defaultdict(list)
for c in coins:
    by[c.split(':')[1]].append(c)
pairs = []
for b, lst in by.items():
    if b == 'ANTH':
        continue
    for i in range(len(lst)):
        for j in range(i + 1, len(lst)):
            pairs.append((lst[i], lst[j]))
pairs.append(('xyz:ANT', 'para:ANTH'))


def pd_roll(g, ok, w):
    """trailing mean of g over the previous w seconds (excluding t), valid seconds only, needs >= w/2 valid points"""
    x = np.where(ok, g, 0.0); c = np.concatenate([[0], np.cumsum(x)]); n = np.concatenate([[0], np.cumsum(ok.astype(float))])
    i = np.arange(len(g)); lo = np.maximum(0, i - w)
    s_ = c[i] - c[lo]; m_ = n[i] - n[lo]
    out = np.full(len(g), np.nan); good = m_ >= w / 2; out[good] = s_[good] / m_[good]
    return out


def funding_rate(coin, t_ms):
    a = ctx.get(coin)
    if not a:
        return 0.0
    ts = [r[0] for r in a]; k = max(0, np.searchsorted(ts, t_ms) - 1)
    return a[k][1]


def trade_vol(coin):
    return sum(p * z for st, p, z in trades.get(coin, []) if T0 <= st < T1)


rows = []; simrows = []
for A, B in pairs:
    a, b = G.get(A), G.get(B)
    if a is None or b is None:
        continue
    ok = ~a['bad'] & ~b['bad']
    if ok.sum() < 60:
        continue
    midA = (a['bp'] + a['ap']) / 2; midB = (b['bp'] + b['ap']) / 2
    g = np.log(midA / midB) * 1e4
    eAB = np.log(a['bp'] / b['ap']) * 1e4; eBA = np.log(b['bp'] / a['ap']) * 1e4
    sprA = np.log(a['ap'] / a['bp']) * 1e4; sprB = np.log(b['ap'] / b['bp']) * 1e4
    gg = g[ok]; e = np.maximum(eAB, eBA)[ok]
    # AR(1) half-life at 1 s on demeaned gap (consecutive valid seconds only)
    x = g - np.nanmean(gg); v = ok[1:] & ok[:-1]
    x0, x1 = x[:-1][v], x[1:][v]
    phi = float(np.dot(x0, x1) / np.dot(x0, x0)) if len(x0) > 30 and np.dot(x0, x0) > 0 else float('nan')
    hl = math.log(0.5) / math.log(phi) if 0 < phi < 1 else float('inf')
    # half-life around zero (gap -> 0 rather than its window mean)
    y0, y1 = g[:-1][v], g[1:][v]
    phi0 = float(np.dot(y0, y1) / np.dot(y0, y0)) if len(y0) > 30 and np.dot(y0, y0) > 0 else float('nan')
    hl0 = math.log(0.5) / math.log(phi0) if 0 < phi0 < 1 else float('inf')
    # minimum-notional at top of book on the cheap/rich legs when an executable cross exists
    rows.append({'pair': f'{A}|{B}', 'secs': int(ok.sum()), 'gap_mean': float(np.mean(gg)), 'gap_sd': float(np.std(gg)),
                 'abs_p50': float(np.percentile(np.abs(gg), 50)), 'abs_p90': float(np.percentile(np.abs(gg), 90)), 'abs_p99': float(np.percentile(np.abs(gg), 99)),
                 'sprA_med': float(np.nanmedian(sprA[ok])), 'sprB_med': float(np.nanmedian(sprB[ok])),
                 'cross_gt0': float(np.mean(e > 0)), 'cross_gt3.6': float(np.mean(e > 3.6)), 'cross_gt7.2': float(np.mean(e > 7.2)), 'cross_gt36': float(np.mean(e > 36)),
                 'edge_max': float(np.max(e)), 'phi': phi, 'halflife_s': hl, 'phi0': phi0, 'halflife0_s': hl0,
                 'volA_usd': trade_vol(A), 'volB_usd': trade_vol(B)})
    if sim and max(rows[-1]['sprA_med'], rows[-1]['sprB_med']) <= MAXSPR:
        theta, exit_bps, maxhold, fee = sim
        pos = None; ti = np.where(ok)[0]
        gs = pd_roll(g, ok, 300) if DEV else None
        for i in ti:
            t = grid[i]
            if pos is None:
                if DEV:
                    if not np.isfinite(gs[i]):
                        continue
                    dev = g[i] - gs[i]
                    if dev > theta:
                        pos = ('A', i, eAB[i], min(a['bs'][i] * a['bp'][i], b['as'][i] * b['ap'][i]), gs[i])
                    elif dev < -theta:
                        pos = ('B', i, eBA[i], min(b['bs'][i] * b['bp'][i], a['as'][i] * a['ap'][i]), gs[i])
                elif eAB[i] > theta:      # A rich: sell A @bid, buy B @ask
                    pos = ('A', i, eAB[i], min(a['bs'][i] * a['bp'][i], b['as'][i] * b['ap'][i]), 0.0)
                elif eBA[i] > theta:    # B rich
                    pos = ('B', i, eBA[i], min(b['bs'][i] * b['bp'][i], a['as'][i] * a['ap'][i]), 0.0)
            else:
                side, i0, e0, notional, mu0 = pos
                cost = np.log(a['ap'][i] / b['bp'][i]) * 1e4 if side == 'A' else np.log(b['ap'][i] / a['bp'][i]) * 1e4
                held = t - grid[i0]
                if DEV:
                    done = (g[i] - mu0 <= exit_bps) if side == 'A' else (mu0 - g[i] <= exit_bps)
                else:
                    done = cost <= exit_bps
                if done or held >= maxhold or i == ti[-1]:
                    # funding: hourly payments at hour boundaries crossed during the hold (short rich leg receives its rate, long cheap leg pays its rate)
                    hours = int(t // 3600) - int(grid[i0] // 3600)
                    rich, cheap = (A, B) if side == 'A' else (B, A)
                    fund = hours * (funding_rate(rich, t * 1000) - funding_rate(cheap, t * 1000)) * 1e4
                    simrows.append({'pair': f'{A}|{B}', 'side': side, 't0': int(grid[i0]), 'held_s': int(held), 'entry_edge': float(e0),
                                    'exit_cost': float(cost), 'fund_bps': float(fund), 'gross': float(e0 - cost + fund),
                                    'net': float(e0 - cost + fund - 4 * fee), 'top_notional': float(notional),
                                    'exit_reason': 'revert' if done else ('maxhold' if held >= maxhold else 'window_end')})
                    pos = None

rows.sort(key=lambda r: -(r['volA_usd'] + r['volB_usd']))
print(f'window {f0}-{f1} min after start ({len(grid)} s); ws reconnects {closes}; pairs {len(rows)}')
hdr = f"{'pair':28s} {'secs':>5s} {'mean':>6s} {'sd':>6s} {'|g|50':>6s} {'|g|90':>6s} {'|g|99':>6s} {'sprA':>5s} {'sprB':>5s} {'x>0':>6s} {'x>3.6':>6s} {'x>7.2':>6s} {'edgeMax':>7s} {'HL_s':>7s} {'HL0_s':>7s} {'volA$k':>7s} {'volB$k':>7s}"
print(hdr)
for r in rows:
    print(f"{r['pair']:28s} {r['secs']:5d} {r['gap_mean']:6.1f} {r['gap_sd']:6.1f} {r['abs_p50']:6.1f} {r['abs_p90']:6.1f} {r['abs_p99']:6.1f} {r['sprA_med']:5.1f} {r['sprB_med']:5.1f} {r['cross_gt0']:6.3f} {r['cross_gt3.6']:6.3f} {r['cross_gt7.2']:6.3f} {r['edge_max']:7.1f} {r['halflife_s']:7.1f} {r['halflife0_s']:7.1f} {r['volA_usd']/1e3:7.0f} {r['volB_usd']/1e3:7.0f}")
summ = {}
if sim:
    n = len(simrows); net = np.array([r['net'] for r in simrows]) if n else np.array([])
    theta, exit_bps, maxhold, fee = sim
    if n:
        gross = np.array([r['gross'] for r in simrows])
        net15 = gross - 4 * fee * 1.5
        t = net.mean() / (net.std(ddof=1) / math.sqrt(n)) if n > 1 and net.std(ddof=1) > 0 else float('nan')
        summ = {'n': n, 'mean_net_bps': float(net.mean()), 't': float(t), 'hit': float(np.mean(net > 0)), 'mean_gross_bps': float(gross.mean()),
                'mean_net_1.5x_bps': float(net15.mean()), 'median_hold_s': float(np.median([r['held_s'] for r in simrows])),
                'median_top_notional_usd': float(np.median([r['top_notional'] for r in simrows])),
                'exit_reasons': dict(collections.Counter(r['exit_reason'] for r in simrows)),
                'by_pair': {p: {'n': len(v), 'mean_net': float(np.mean(v))} for p, v in ((p, [r['net'] for r in simrows if r['pair'] == p]) for p in sorted({r['pair'] for r in simrows}))}}
    else:
        summ = {'n': 0}
    print(f'\nSIM {"DEV" if DEV else "LEVEL"} theta={theta} exit<={exit_bps} maxhold={maxhold}s fee/side={fee}bps:', json.dumps(summ, indent=1))
if outjson:
    json.dump({'window_min': [f0, f1], 'pairs': rows, 'sim': sim, 'sim_summary': summ, 'trades': simrows}, open(outjson, 'w'), indent=1)
