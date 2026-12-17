"""Shared helpers for the carry study (PREREG.md). Read-only on research/data/carry."""
import json, os, re, datetime as dt, collections, math
import numpy as np

D = '/Users/cooperthorne/Downloads/btc15m-bot/research/data/carry/'
OUT = '/Users/cooperthorne/Downloads/btc15m-bot/research/ideas/carry/'
WK = 365 / 7                     # weeks per year
LAST_MONDAY = dt.date(2026, 12, 7)

TAKER = {'HL': 0.00045, 'BN': 0.0005, 'BY': 0.00055, 'OK': 0.0005, 'H3': 0.0009}
MAKER = {'HL': 0.00015, 'BN': 0.0002, 'BY': 0.0002, 'OK': 0.0002, 'H3': 0.0003}
SPOT = 0.001
BROKER = 0.005


def norm(b):
    m = re.match(r'^(1000000|100000|10000|1000|100|1M)([A-Z0-9]+)$', b)
    if m and not m.group(2).isdigit():
        return m.group(2), (1_000_000 if m.group(1) == '1M' else int(m.group(1)))
    m = re.match(r'^([A-Z]+)1000$', b)
    if m:
        return m.group(1), 1000
    return b, 1


class Panel:
    def __init__(self):
        z = np.load(D + 'panel.npz')
        self.F = z['F']
        meta = json.load(open(D + 'panel_listings.json'))
        self.day0 = dt.date.fromisoformat(meta['day0'])
        self.L = meta['listings']
        self.idx = {l['id']: i for i, l in enumerate(self.L)}
        self.act = np.isfinite(self.F)
        Fz = np.nan_to_num(self.F)
        n = self.F.shape[0]
        self.cs = np.hstack([np.zeros((n, 1)), np.cumsum(Fz, axis=1)])
        self.ca = np.hstack([np.zeros((n, 1)), np.cumsum(self.act, axis=1)])
        self.ND = self.F.shape[1]

    def d(self, date):           # date -> day index
        return (date - self.day0).days

    def date(self, k):
        return self.day0 + dt.timedelta(int(k))

    def wsum(self, i, a, b):     # sum over days [a, b)
        return self.cs[i, b] - self.cs[i, a]

    def nact(self, i, a, b):
        return self.ca[i, b] - self.ca[i, a]

    def elig(self, i, m, ndays=8):   # active on all of [m-ndays, m)
        return m - ndays >= 0 and self.nact(i, m - ndays, m) == ndays

    def realised(self, legs_signs, a, b):
        """sum of sign*F over days [a,b) for all legs, stopping at the first day any leg is inactive.
        returns (gross, days_held)"""
        g, k = 0.0, 0
        for dd in range(a, min(b, self.ND)):
            if not all(self.act[i, dd] for i, _ in legs_signs):
                break
            g += sum(s * self.F[i, dd] for i, s in legs_signs)
            k += 1
        return g, k

    def mondays(self, start=None, end=LAST_MONDAY):
        d0 = self.day0 + dt.timedelta((7 - self.day0.weekday()) % 7)
        out = []
        while d0 <= end:
            if start is None or d0 >= start:
                out.append(d0)
            d0 += dt.timedelta(7)
        return out


def load_px(path):
    if not os.path.exists(path):
        return None
    rows = json.load(open(path))
    if not rows:
        return None
    return {dt.datetime.fromtimestamp(r[0] / 1000, dt.timezone.utc).date(): r for r in rows}


def px_path(l):
    v, s = l['venue'], l['sym']
    if v == 'HL':
        return D + f'px/hl_{s}_1d.json'
    if v == 'H3':
        return D + f'px/hl_{s.replace(":", "__")}_1d.json'
    if v == 'BN':
        return D + f'px/bn_{s}_1d.json'
    if v == 'BY':
        return D + f'px/by_{s}_1d.json'
    return None


def ratio_check(la, pa, lb, pb):
    """median per-unit close ratio over overlapping days; None if no overlap"""
    if pa is None or pb is None:
        return None
    common = sorted(set(pa) & set(pb))
    if len(common) < 3:
        return None
    r = [(pa[d][4] / la['mult']) / (pb[d][4] / lb['mult']) for d in common if pa[d][4] > 0 and pb[d][4] > 0]
    return float(np.median(r)) if r else None


def identity(P, ref, other, cache={}):
    """PREREG identity rule: daily-close median ratio in [0.95,1.05]; else live marks; else 'unverified'."""
    key = (ref['id'], other['id'])
    if key in cache:
        return cache[key]
    if ref['id'] not in cache:
        cache[ref['id']] = load_px(px_path(ref)) if px_path(ref) else None
    if other['id'] not in cache:
        cache[other['id']] = load_px(px_path(other)) if px_path(other) else None
    r = ratio_check(other, cache[other['id']], ref, cache[ref['id']])
    if r is not None:
        res = ('ok' if 0.95 <= r <= 1.05 else 'reject', r, 'daily')
    else:
        ma, mb = ref.get('mark'), other.get('mark')
        if ma and mb and ma == ma and mb == mb and not ref.get('delisted_now') and not other.get('delisted_now'):
            r = (mb / other['mult']) / (ma / ref['mult'])
            res = ('ok' if 0.95 <= r <= 1.05 else 'reject', r, 'snapshot')
        else:
            res = ('unverified', None, 'none')
    cache[key] = res
    return res


def stats(period_rets, n_periods, per_year, k_capital):
    """period_rets: list of portfolio returns over ACTIVE periods (per unit of one-leg notional);
    n_periods: total periods in the half (active + idle)."""
    x = np.array(period_rets, float)
    n = len(x)
    out = {'active_periods': n, 'periods': n_periods}
    if n == 0:
        return out
    m = x.mean()
    sd = x.std(ddof=1) if n > 1 else float('nan')
    out.update({
        'mean_pct': 100 * m,
        't': (m / (sd / math.sqrt(n))) if n > 1 and sd > 0 else float('nan'),
        'share_pos': float((x > 0).mean()),
        'worst_pct': 100 * x.min(),
        'best_pct': 100 * x.max(),
        'apr_gross_notional_active_pct': 100 * m * per_year / 2,
        'apr_capital_active_pct': 100 * m * per_year / k_capital,
        'apr_capital_calendar_pct': 100 * x.sum() / n_periods * per_year / k_capital,
        'apr_gross_notional_calendar_pct': 100 * x.sum() / n_periods * per_year / 2,
    })
    return out


def passes(s_later, s_later_2x):
    return bool(s_later.get('active_periods', 0) > 1 and s_later['mean_pct'] > 0 and s_later['t'] > 2.4
                and s_later['share_pos'] >= 0.6 and s_later_2x.get('mean_pct', -1) > 0)


def fmt(s):
    if not s.get('active_periods'):
        return 'no active periods'
    return (f"n={s['active_periods']}/{s['periods']} mean {s['mean_pct']:+.3f}%  t {s['t']:+.2f}  pos {100*s['share_pos']:.0f}%  "
            f"worst {s['worst_pct']:+.2f}%  APR on capital {s['apr_capital_active_pct']:+.1f}% (calendar {s['apr_capital_calendar_pct']:+.1f}%)  "
            f"on gross notional {s['apr_gross_notional_active_pct']:+.1f}%")
