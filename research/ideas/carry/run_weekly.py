"""S1 (cross-venue perp-perp) and S2 (spot-perp) walk-forward, exactly as PREREG.md sections 2, 3, 5.
python3 -I run_weekly.py s1|s2   -> results_s1.json / results_s2.json (+ rows) and a printed summary
"""
import sys, json, collections, datetime as dt
import numpy as np
import os as _os, sys as _sys
_sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
from lib_carry import *

P = Panel()
L = P.L
by_base = collections.defaultdict(lambda: collections.defaultdict(list))
for i, l in enumerate(L):
    by_base[l['base']][l['venue']].append(i)

def pick(ref_i, cands, P):
    """identity-checked counter listing for one venue; prefer longest overlap with ref (PREREG 0)"""
    best, best_ov, status = None, -1, None
    for j in cands:
        st = identity(P, L[ref_i], L[j])
        if st[0] == 'reject':
            continue
        ov = int((P.act[ref_i] & P.act[j]).sum())
        if ov > best_ov:
            best, best_ov, status = j, ov, st
    return best, status

def build_s1(venues=('BN', 'BY'), anchor='HL'):
    """universe: base -> (anchor listing, {venue: listing}), identity-checked against the HL listing"""
    U, audit = {}, collections.Counter()
    for base, vv in by_base.items():
        if not vv.get('HL'):
            continue
        h = vv['HL'][0]
        others = {}
        for X in ('BN', 'BY', 'OK'):
            if vv.get(X):
                j, st = pick(h, vv[X], P)
                if j is None:
                    audit[f'{X}:rejected'] += 1
                    continue
                others[X] = (j, st[0])
                audit[f'{X}:{st[0]}:{st[2]}'] += 1
        if others:
            U[base] = (h, others)
    return U, audit

def week_loop(cand_fn, mondays, lag=0):
    """cand_fn(m) -> list of dicts with keys: base, legs [(i,sign)], trail_ann, cost_taker, cost_maker, key, venues.
    Returns rows (one per entered position) using the primary threshold already applied in cand_fn."""
    rows = []
    for M in mondays:
        m = P.d(M)
        for c in cand_fn(m):
            a = m + 7 * lag
            g, k = P.realised(c['legs'], a, a + 7)
            if k == 0:
                continue          # a leg is gone at entry: no trade
            rows.append({**{x: c[x] for x in c if x != 'legs'}, 'week': str(M), 'gross': g, 'days': k,
                         'legs_ids': [L[i]['id'] for i, _ in c['legs']]})
    return rows

def series(rows, mondays, cost_key='cost_taker', cost_mult=1.0, top=None, holdover=False):
    """weekly portfolio returns (active weeks only) per unit one-leg notional"""
    byw = collections.defaultdict(list)
    for r in rows:
        byw[r['week']].append(r)
    if holdover:
        prev = set()
        weeks = [str(M) for M in mondays]
        keysets = {w: {r['key'] for r in byw.get(w, [])} for w in weeks}
    out = {}
    for wi, M in enumerate(mondays):
        w = str(M)
        rs = byw.get(w, [])
        if top:
            rs = sorted(rs, key=lambda r: -r['trail_ann'])[:top]
        if not rs:
            continue
        nets = []
        for r in rs:
            c = r[cost_key] * cost_mult
            if holdover:
                half = c / 2
                opened = r['key'] not in keysets.get(str(mondays[wi - 1]), set()) if wi > 0 else True
                closed = r['key'] not in keysets.get(str(mondays[wi + 1]), set()) if wi + 1 < len(mondays) else True
                c = half * (opened + closed)
            nets.append(r['gross'] - c)
        out[w] = (sum(nets) / top) if top else float(np.mean(nets))
    return out

def summarise(name, rows, mondays, k_cap, extra=None):
    n = len(mondays)
    halves = {'design': mondays[:n // 2], 'later': mondays[n // 2:]}
    res = {'name': name, 'n_positions': len(rows), 'first_week': str(mondays[0]) if mondays else None,
           'split_week': str(mondays[n // 2]) if mondays else None, 'last_week': str(mondays[-1]) if mondays else None}
    variants = {
        'primary_taker': dict(),
        'maker': dict(cost_key='cost_maker'),
        'taker_2x': dict(cost_mult=2.0),
        'top5_taker': dict(top=5),
        'top5_taker_2x': dict(top=5, cost_mult=2.0),
        'holdover_taker': dict(holdover=True),
        'holdover_taker_2x': dict(holdover=True, cost_mult=2.0),
    }
    for vn, kw in variants.items():
        res[vn] = {}
        for hn, ms in halves.items():
            ws = set(str(M) for M in ms)
            rr = [r for r in rows if r['week'] in ws]
            s = series(rr, ms, **kw)
            st = stats(list(s.values()), len(ms), WK, k_cap if not kw.get('top') else k_cap)
            rr_pos = [r for r in rr] if not kw.get('top') else None
            st['positions'] = len(rr)
            if rr:
                st['flip_rate'] = float(np.mean([r['gross'] < 0 for r in rr]))
                st['mean_trail_ann_pct'] = 100 * float(np.mean([r['trail_ann'] for r in rr]))
                st['mean_real_ann_pct'] = 100 * float(np.mean([r['gross'] / max(r['days'], 1) * 365 for r in rr]))
                st['avg_positions_per_active_week'] = len(rr) / max(1, st['active_periods'])
            res[vn][hn] = st
    res['PASS'] = passes(res['primary_taker']['later'], res['taker_2x']['later'])
    if extra:
        res.update(extra)
    return res

def print_res(res):
    print(f"\n=== {res['name']}: positions {res['n_positions']}, weeks {res['first_week']} .. {res['last_week']}, later half from {res['split_week']}  PASS={res['PASS']}")
    for vn in [k for k in res if isinstance(res[k], dict) and 'later' in res[k]]:
        for hn in ('design', 'later'):
            s = res[vn][hn]
            extra = f"  flip {100*s['flip_rate']:.0f}%  trail {s['mean_trail_ann_pct']:.0f}%/yr -> realised {s['mean_real_ann_pct']:.0f}%/yr  pos/wk {s['avg_positions_per_active_week']:.1f}" if s.get('positions') else ''
            print(f"  {vn:18s} {hn:6s} {fmt(s)}{extra}")

# ------------------------------------------------------------------ S1
def run_s1():
    U, audit = build_s1()
    print('S1 universe bases', len(U), dict(audit))
    allm = P.mondays()

    def cands(venues, exclude_unverified=False, exclude_hl_delisted=False, pair_mode='HL'):
        def fn(m):
            out = []
            for base, (h, others) in U.items():
                if exclude_hl_delisted and L[h]['delisted_now']:
                    continue
                best = None
                if pair_mode == 'HL':
                    if not P.elig(h, m):
                        continue
                    th = P.wsum(h, m - 7, m)
                    for X, (j, st) in others.items():
                        if X not in venues or not P.elig(j, m):
                            continue
                        if exclude_unverified and st == 'unverified':
                            continue
                        Dv = th - P.wsum(j, m - 7, m)
                        if best is None or abs(Dv) > abs(best[0]):
                            best = (Dv, h, 'HL', j, X)
                else:   # BN-BY pairs within the HL universe
                    if 'BN' not in others or 'BY' not in others:
                        continue
                    a, b = others['BN'][0], others['BY'][0]
                    if not (P.elig(a, m) and P.elig(b, m)):
                        continue
                    best = (P.wsum(a, m - 7, m) - P.wsum(b, m - 7, m), a, 'BN', b, 'BY')
                if best is None:
                    continue
                Dv, i, vi, j, vj = best
                A = abs(Dv) * WK
                out.append({'base': base, 'D': Dv, 'trail_ann': A, 'pair': f'{vi}-{vj}',
                            'eligible_only': A < 0.20,
                            'legs': [(i, 1), (j, -1)] if Dv > 0 else [(j, 1), (i, -1)],
                            'short': (vi if Dv > 0 else vj), 'key': (base, vj, Dv > 0),
                            'cost_taker': 2 * (TAKER[vi] + TAKER[vj]), 'cost_maker': 2 * (MAKER[vi] + MAKER[vj])})
            return out
        return fn

    def run(name, venues=('BN', 'BY'), **kw):
        fn = cands(venues, **kw)
        # history = Mondays from the first with >=1 eligible candidate
        first = next((M for M in allm if fn(P.d(M))), None)
        ms = [M for M in allm if first and M >= first]
        entered = lambda m: [c for c in fn(m) if not c['eligible_only']]
        rows = week_loop(entered, ms)
        res = summarise(name, rows, ms, k_cap=2 / 3)
        lag_rows = week_loop(entered, [M for M in ms if P.d(M) + 14 <= P.ND], lag=1)
        res['lag1_taker'] = {}
        n = len(ms)
        for hn, half in (('design', ms[:n // 2]), ('later', ms[n // 2:])):
            ws = set(str(M) for M in half)
            rr = [r for r in lag_rows if r['week'] in ws]
            s = series(rr, half)
            res['lag1_taker'][hn] = stats(list(s.values()), len(half), WK, 2 / 3)
            res['lag1_taker'][hn]['positions'] = len(rr)
            if rr:
                res['lag1_taker'][hn]['flip_rate'] = float(np.mean([r['gross'] < 0 for r in rr]))
                res['lag1_taker'][hn]['mean_trail_ann_pct'] = 100 * float(np.mean([r['trail_ann'] for r in rr]))
                res['lag1_taker'][hn]['mean_real_ann_pct'] = 100 * float(np.mean([r['gross'] / max(r['days'], 1) * 365 for r in rr]))
                res['lag1_taker'][hn]['avg_positions_per_active_week'] = len(rr) / max(1, res['lag1_taker'][hn]['active_periods'])
        res['by_pair'] = dict(collections.Counter(r['pair'] for r in rows))
        res['truncated'] = sum(1 for r in rows if r['days'] < 7)
        res['eligible_bases_per_week_median'] = float(np.median([len(fn(P.d(M))) for M in ms[::4]])) if ms else 0
        return res, rows

    out = {}
    res, rows = run('S1 primary HL-vs-(BN|BY)')
    out['primary'] = res; print_res(res)
    json.dump(rows, open(D + 'rows_s1_primary.json', 'w'), default=str)
    for name, kw in [('S1 HL-BN only', dict(venues=('BN',))), ('S1 HL-BY only', dict(venues=('BY',))),
                     ('S1 HL-OKX (3 months)', dict(venues=('OK',))),
                     ('S1 BN-BY (within HL universe)', dict(pair_mode='BNBY')),
                     ('S1 excl. unverified', dict(exclude_unverified=True)),
                     ('S1 excl. HL-delisted', dict(exclude_hl_delisted=True))]:
        r2, rows2 = run(name, **kw)
        out[name] = r2; print_res(r2)
        if 'OKX' in name:
            json.dump(rows2, open(D + 'rows_s1_okx.json', 'w'), default=str)
    out['universe_audit'] = dict(audit)
    out['universe_bases'] = len(U)
    json.dump(out, open(OUT + 'results_s1.json', 'w'), indent=1, default=str)

# ------------------------------------------------------------------ S2
def spot_windows():
    """Binance spot USDT pairs: base -> (first_day_idx, last_day_idx, sym) from daily klines"""
    import glob, os, re
    W = {}
    snap = json.load(open(D + 'ctx/snapshot.json'))
    info = {s['symbol']: s for s in snap['bnSpotInfo']['symbols']}
    for f in glob.glob(D + 'px/bns_*_1d.json'):
        sym = os.path.basename(f)[4:-8]
        rows = json.load(open(f))
        if not rows or sym not in info:
            continue
        b = info[sym]['baseAsset']
        days = sorted(dt.datetime.fromtimestamp(r[0] / 1000, dt.timezone.utc).date() for r in rows if r[5] > 0)
        if not days:
            continue
        a, z = P.d(days[0]), P.d(days[-1])
        if info[sym]['status'] == 'TRADING':
            z = P.ND - 1
        W.setdefault(b, []).append((a, z, sym, {dt.datetime.fromtimestamp(r[0] / 1000, dt.timezone.utc).date(): r for r in rows}))
    return W

def run_s2():
    W = spot_windows()
    print('Binance spot USDT pairs with klines:', sum(len(v) for v in W.values()))
    # perp listings per base (HL, BN, BY), identity-checked against the Binance spot pair
    U, audit = {}, collections.Counter()
    for b, wins in W.items():
        for (a, z, sym, px) in wins:
            nb, mult = norm(b)
            sl = {'id': 'SPOT|' + sym, 'venue': 'SPOT', 'sym': sym, 'mult': mult, 'delisted_now': False, 'mark': None}
            # spot base names on Binance are already unit names (PEPE); perps may be 1000PEPE (normalised in panel)
            perps = {}
            for V in ('HL', 'BN', 'BY', 'OK'):
                best, ov_best = None, -1
                for j in by_base.get(nb, {}).get(V, []):
                    pj = load_px(px_path(L[j])) if px_path(L[j]) else None
                    r = ratio_check(L[j], pj, sl, px) if pj else None
                    if r is None:
                        audit[f'{V}:unverified'] += 1
                        st = 'unverified'
                    elif 0.95 <= r <= 1.05:
                        st = 'ok'
                    else:
                        audit[f'{V}:rejected'] += 1
                        continue
                    ov = int(P.act[j, a:z + 1].sum())
                    if ov > ov_best:
                        best, ov_best = (j, st), ov
                if best:
                    perps[V] = best
                    audit[f'{V}:{best[1]}'] += 1
            if perps:
                key = nb
                # if several spot pairs map to the same base keep the longest window
                if key not in U or (z - a) > (U[key][1] - U[key][0]):
                    U[key] = (a, z, sym, perps)
    print('S2 universe bases', len(U), dict(audit))
    allm = P.mondays()

    def cands(venues, exclude_unverified=False):
        def fn(m):
            out = []
            for b, (a, z, sym, perps) in U.items():
                if not (a <= m - 1 and z >= m + 6):
                    continue
                best = None
                for V, (j, st) in perps.items():
                    if V not in venues or not P.elig(j, m):
                        continue
                    if exclude_unverified and st == 'unverified':
                        continue
                    t = P.wsum(j, m - 7, m)
                    if best is None or t > best[0]:
                        best = (t, j, V)
                if best is None:
                    continue
                t, j, V = best
                A = t * WK
                out.append({'base': b, 'trail_ann': A, 'eligible_only': A < 0.15, 'pair': f'SPOT-{V}', 'short': V,
                            'legs': [(j, 1)], 'key': (b, V),
                            'cost_taker': 2 * (SPOT + TAKER[V]), 'cost_maker': 2 * (SPOT + MAKER[V])})
            return out
        return fn

    def run(name, venues=('HL', 'BN', 'BY'), **kw):
        fn = cands(venues, **kw)
        first = next((M for M in allm if fn(P.d(M))), None)
        ms = [M for M in allm if first and M >= first]
        entered = lambda m: [c for c in fn(m) if not c['eligible_only']]
        rows = week_loop(entered, ms)
        res = summarise(name, rows, ms, k_cap=4 / 3)
        lag_rows = week_loop(entered, [M for M in ms if P.d(M) + 14 <= P.ND], lag=1)
        n = len(ms)
        res['lag1_taker'] = {}
        for hn, half in (('design', ms[:n // 2]), ('later', ms[n // 2:])):
            ws = set(str(M) for M in half)
            rr = [r for r in lag_rows if r['week'] in ws]
            s = series(rr, half)
            res['lag1_taker'][hn] = stats(list(s.values()), len(half), WK, 4 / 3)
            res['lag1_taker'][hn]['positions'] = len(rr)
            if rr:
                res['lag1_taker'][hn]['flip_rate'] = float(np.mean([r['gross'] < 0 for r in rr]))
                res['lag1_taker'][hn]['mean_trail_ann_pct'] = 100 * float(np.mean([r['trail_ann'] for r in rr]))
                res['lag1_taker'][hn]['mean_real_ann_pct'] = 100 * float(np.mean([r['gross'] / max(r['days'], 1) * 365 for r in rr]))
                res['lag1_taker'][hn]['avg_positions_per_active_week'] = len(rr) / max(1, res['lag1_taker'][hn]['active_periods'])
        res['by_pair'] = dict(collections.Counter(r['pair'] for r in rows))
        res['truncated'] = sum(1 for r in rows if r['days'] < 7)
        return res, rows

    out = {}
    res, rows = run('S2 primary (Binance spot + best of HL/BN/BY perp)')
    out['primary'] = res; print_res(res)
    json.dump(rows, open(D + 'rows_s2_primary.json', 'w'), default=str)
    for name, kw in [('S2 perp HL only', dict(venues=('HL',))), ('S2 perp BN only', dict(venues=('BN',))),
                     ('S2 perp BY only', dict(venues=('BY',))), ('S2 perp OKX (3 months)', dict(venues=('OK',))),
                     ('S2 excl. unverified', dict(exclude_unverified=True))]:
        r2, _ = run(name, **kw)
        out[name] = r2; print_res(r2)
    out['universe_audit'] = dict(audit); out['universe_bases'] = len(U)
    json.dump(out, open(OUT + 'results_s2.json', 'w'), indent=1, default=str)

if __name__ == '__main__':
    {'s1': run_s1, 's2': run_s2}[sys.argv[1]]()
