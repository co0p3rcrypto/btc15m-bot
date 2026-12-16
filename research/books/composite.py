"""Pre-registration 22: composite ten-minute predictor, fitted before World existed, then scored on World.

Frozen before running. Written after the pre-registration 21 screen. Feature choice used both of its periods (2021-2023 and
2024-May 2026), so neither is clean any more. The clean tests are:
  stage B  Binance spot 15 Jun - 14 Dec 2026, never read by this pipeline before
  stage C  World's recorded WXBTC15M books for the same period (research/books/composite.mjs)

Model
  * Decision at minute 5 of each 15-minute window (World second 300). Features use completed Binance minutes only.
  * Features, as defined in spotscreen.py: r5, r15, tk5, tk15, eth5, eth1, dbasis15, round. Chosen because they had the
    same sign with |t| >= 2.5 in both screen periods at D=5.
  * Winsorise each feature at its pre-World 0.5% and 99.5% quantiles.
  * Ordinary least squares of z on the features plus an intercept, fitted on all pre-World windows (2021-01 .. 2026-05).
    The score excludes the intercept.
  * Cuts: the pre-World 90th/10th and 97.5th/2.5th percentiles of the score.
Signals
  * score >= upper cut: buy YES; score <= lower cut: buy NO.
  * Two variants: decile and 2.5% tails.
  * Writes research/books/composite-signals.json for World windows from 15 Jun 2026 08:30 UTC.
Stage B report: mean z of signalled windows on recent Binance data, by variant.
Stage C pass rule (in composite.mjs, protocol 9 economics, 5 s fill, $5 daily cap):
  * whole 26 weeks: >= 60 fills, +1c mean > 0, 10 s mean > 0, ex-best-5 > 0, pooled +1c weekly t > 2.4;
  * each half: +1c mean > 0;
  * later half: exact sign-flip p <= 0.05/2;
  * no cash exhaustion.
"""
import json
from datetime import datetime, timezone
import numpy as np

FEATURES = ['r5', 'r15', 'tk5', 'tk15', 'eth5', 'eth1', 'dbasis15', 'round']
D = 5

def rolling_std(x, w):
    s = np.full(len(x), np.nan)
    cs = np.cumsum(np.nan_to_num(x)); cs2 = np.cumsum(np.nan_to_num(x) ** 2)
    s[w:] = np.sqrt(np.maximum((cs2[w:] - cs2[:-w]) / w - ((cs[w:] - cs[:-w]) / w) ** 2, 0))
    return s

def rsum(x, w):
    cs = np.concatenate([[0], np.cumsum(np.nan_to_num(x))])
    out = np.full(len(x), np.nan); out[w - 1:] = cs[w:] - cs[:-w]
    return out

def build(root):
    load = lambda n: np.load(root + n + '.npz')['data']
    B, E, P = load('btc_spot'), load('eth_spot'), load('btc_perp')
    origin = int(np.load(root + 'btc_spot.npz')['origin'])
    bo, bc, bv, btb = B.T
    ec, pc = E[:, 1], P[:, 1]
    lc = np.log(bc); ret = np.diff(lc, prepend=np.nan); eret = np.diff(np.log(ec), prepend=np.nan)
    mid = (bo + bc) / 2
    sd60, esd60 = rolling_std(ret, 60), rolling_std(eret, 60)
    vol5, tb5, tb15, v15 = rsum(bv, 5), rsum(btb, 5), rsum(btb, 15), rsum(bv, 15)
    basis = np.log(pc / bc); bsd = rolling_std(basis, 1440)
    N = len(B)
    idx = np.arange(1500, N - 16)
    windows = idx[((origin // 60 + idx) % 15) == 0]  # 15-minute aligned UTC windows with 25 h of history
    last = windows + D - 1
    sig = sd60[last]
    nr = lambda k: (lc[last] - lc[last - k]) / (sig * np.sqrt(k))
    S, C = bc[last], mid[windows + 14]
    with np.errstate(all='ignore'):
        z = np.log(C / S) / (sig * np.sqrt(15 - D - .5))
        f = {'r5': nr(5), 'r15': nr(15), 'tk5': 2 * tb5[last] / vol5[last] - 1, 'tk15': 2 * tb15[last] / v15[last] - 1,
             'eth5': np.log(ec[last] / ec[last - 5]) / (esd60[last] * np.sqrt(5)) - nr(5),
             'eth1': np.log(ec[last] / ec[last - 1]) / esd60[last] - nr(1),
             'dbasis15': (basis[last] - basis[last - 15]) / bsd[last], 'round': (S % 1000) / 1000 - .5}
    X = np.column_stack([f[k] for k in FEATURES])
    return origin + windows * 60, X, z

def main():
    t0, X0, z0 = build('research/data/long/')
    ok = np.isfinite(X0).all(1) & np.isfinite(z0) & (np.abs(z0) < 10)
    lo, hi = np.quantile(X0[ok], [.005, .995], axis=0)
    clip = lambda X: np.clip(X, lo, hi)
    A = np.column_stack([np.ones(ok.sum()), clip(X0[ok])])
    beta, *_ = np.linalg.lstsq(A, z0[ok], rcond=None)
    score0 = clip(X0[ok]) @ beta[1:]
    cuts = {'decile': np.quantile(score0, [.1, .9]).tolist(), 'tail2.5': np.quantile(score0, [.025, .975]).tolist()}
    def summary(score, z):
        out = {}
        for k, (a, b) in cuts.items():
            up, dn = score >= b, score <= a
            signed = np.concatenate([z[up], -z[dn]])
            out[k] = {'n': int(len(signed)), 'meanSignedZ': float(signed.mean()), 'se': float(signed.std() / np.sqrt(len(signed)))}
        return out
    inSample = summary(score0, z0[ok])
    t1, X1, z1 = build('research/data/long-recent/')
    start, end = 1781512200, 1797237000
    m = (t1 >= start) & (t1 < end) & np.isfinite(X1).all(1)
    score1 = clip(X1[m]) @ beta[1:]
    zz = z1[m]; okz = np.isfinite(zz) & (np.abs(zz) < 10)
    stageB = summary(score1[okz], zz[okz])
    signals = {}
    for k, (a, b) in cuts.items():
        signals[k] = [{'t': int(t), 'side': 'yes' if s >= b else 'no', 'score': float(s)} for t, s in zip(t1[m], score1) if s >= b or s <= a]
    json.dump({'prereg': 'research/books/composite.py', 'features': FEATURES, 'beta': beta.tolist(), 'clip': [lo.tolist(), hi.tolist()],
               'cuts': cuts, 'inSample': inSample, 'stageB': stageB, 'signals': signals}, open('research/books/composite-signals.json', 'w'))
    print('beta', dict(zip(['icpt'] + FEATURES, np.round(beta, 4))))
    print('in-sample (pre-World)', inSample)
    print('stage B (Binance Jun-Dec 2026)', stageB)
    print('signals', {k: len(v) for k, v in signals.items()})

if __name__ == '__main__':
    main()
