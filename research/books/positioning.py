"""Futures positioning and peer activity, using closed observations only. See POSITIONING.md."""
from datetime import datetime, timezone
import numpy as np
from pullback import BASE, START, END, PAIRS, ROOT

ORIGIN = int(datetime(2026, 6, 7, tzinfo=timezone.utc).timestamp())
WEEK_BARS = 7 * 288


def trailing(x, index, qs, gap=1, length=WEEK_BARS, minimum=WEEK_BARS):
    """Quantiles from [index-gap-length+1, index-gap]. Missing rows stay missing."""
    right = np.asarray(index) - gap
    if right.min() < length-1 or right.max() >= len(x):
        raise ValueError('Insufficient history')
    out = np.full((len(qs), len(right)), np.nan)
    for start in range(0, len(right), 512):
        end = min(start+512, len(right))
        recent = x[right[start:end, None] - np.arange(length)]
        valid = np.isfinite(recent).sum(axis=1) >= minimum
        if valid.any():
            out[:, start:end][:, valid] = np.nanquantile(recent[valid], qs, axis=1)
    return out


def pressure(metrics, idx):
    # An m-3 ... m change is known at m + release buffer. Its reference ends at m-3.
    changes = np.full(metrics.shape, np.nan)
    changes[3:] = np.log(metrics[3:] / metrics[:-3])
    oi, top, all_accounts = changes.T
    lo, hi = trailing(oi, idx, [.05, .95], gap=3, minimum=1900)
    z = oi[idx]
    low, high = (z <= lo) & (z < hi), (z >= hi) & (z > lo)
    top_cut = trailing(np.abs(top), idx, [.75], gap=3, minimum=1900)[0]
    crowd_cut = trailing(np.abs(all_accounts), idx, [.75], gap=3, minimum=1900)[0]
    t, a = top[idx], all_accounts[idx]
    opposing = (t*a < 0) & (np.abs(t) > top_cut) & (np.abs(a) > crowd_cut)
    return low, high, np.where(opposing, np.sign(t), 0)


def peers(returns, idx):
    """Each row is one complete 5-minute log return ending on its timestamp."""
    if idx.min() < 288 or idx.max() >= len(returns):
        raise ValueError('Bad peer time')
    scaled = []
    for asset in returns.T:
        previous = asset[idx[:, None]-np.arange(1, 289)]
        rms = np.sqrt(np.mean(previous**2, axis=1))
        scaled.append(np.divide(asset[idx], rms, where=rms > 0, out=np.full(len(idx), np.nan)))
    values = np.array(scaled)
    med = np.median(values[1:], axis=0)
    direction = np.sign(med)
    agree = (direction * values[1:] > 0).sum(axis=0)
    diverged = direction * (med - values[0]) >= .75
    return np.where((agree >= 5) & (np.abs(med) >= .75) & diverged, direction, 0)


def checkpoint_data(metrics, returns, times):
    # Decision seconds 60 and 360 fall after the completed five-minute boundaries t and t+300.
    j = (times - BASE) // 300
    btc = returns[:, 0]
    cutoff = trailing(np.abs(btc), j, [.50])[0]
    move = np.where(np.abs(btc[j]) >= cutoff, np.sign(btc[j]), 0)
    relative = peers(returns, j)
    features = []
    for lag in [300, 600]:
        idx = (times - ORIGIN - lag) // 300
        low, high, shift = pressure(metrics, idx)
        features.extend([low * move, high * move, shift, relative])
    return np.column_stack(features).astype('i1')


def main():
    metrics = np.fromfile(ROOT/'metrics.f64', dtype='<f8').reshape(-1, 3)
    closes = []
    for coin in PAIRS:
        bars = np.fromfile(ROOT/f'{coin}USDT.f64', dtype='<f8').reshape(-1, 8)
        if len(bars) != (END-BASE)//60 or np.any(~np.isfinite(bars[:, 3])) or np.min(bars[:, 3]) <= 0:
            raise ValueError('Incomplete close history')
        closes.append(bars[4::5, 3])
    # Row j of closes ends at BASE+(j+1)*300. Index the returns by actual closing time.
    returns = np.full((len(closes[0])+1, len(closes)), np.nan)
    returns[2:] = np.diff(np.log(np.column_stack(closes)), axis=0)
    times = np.ravel(np.arange(START, END, 900)[:, None] + [0, 300])
    signal = checkpoint_data(metrics, returns, times)
    signal.tofile(ROOT/'positioning.i8')
    print('Nonzero directions by lag', np.count_nonzero(signal, axis=0))


if __name__ == '__main__':
    main()
