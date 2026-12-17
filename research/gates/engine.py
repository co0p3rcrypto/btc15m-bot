"""Causal bar-level research. All prices and funding are exchange-history proxies."""
import csv
import io
from pathlib import Path
from zipfile import ZipFile

import numpy as np

HOUR = 3_600_000

def raw_funding(root, symbol):
    for path in sorted((Path(root)/symbol).glob(f"{symbol}-fundingRate-*.zip")):
        with ZipFile(path) as z:
            if len(z.namelist()) != 1:
                raise ValueError("Unexpected funding archive")
            with io.TextIOWrapper(z.open(z.namelist()[0])) as f:
                for row in csv.reader(f):
                    if row[0] == "calc_time":
                        continue
                    yield int(row[0]), float(row[-1])

def funding_at_open(times, events):
    """Charge the position carried through the event. The signal sees it at the bar close."""
    if not len(times) or (np.diff(times) != HOUR).any():
        raise ValueError("Expected a complete hourly price grid")
    funding = np.zeros(len(times))
    previous = None
    for ts, rate in events:
        t, delay = divmod(ts, HOUR)
        t *= HOUR
        if not times[0] <= t <= times[-1]:
            continue
        if delay >= 60000 or not np.isfinite(rate) or (previous is not None and
                not 0 < t - previous <= 8*HOUR):
            raise ValueError(f"Missing or ambiguous funding observation at {ts}")
        if previous is None and t-times[0] >= 8*HOUR:
            raise ValueError("Missing initial funding")
        previous = t
        funding[(t-times[0])//HOUR] = rate
    if previous is None or times[-1]-previous >= 8*HOUR:
        raise ValueError("Missing final funding")
    return funding

def validate_positions(values, n):
    a = np.asarray(values, float)
    if a.shape != (n,) or not np.isin(a, [-1, 0, 1]).all():
        raise ValueError("Expected one finite target in {-1,0,1} per bar")
    return a

def checked_signals(strategy, df, params, ends):
    """Reject changed historical decisions on truncated input. A diagnostic, no proof of causality."""
    signal = validate_positions(strategy.signals(df.copy(), params.copy()), len(df))
    switches = np.flatnonzero(np.diff(signal, prepend=0))
    sample = np.unique(np.r_[list(ends), switches[:2]+1, switches[-2:]+1]).astype(int)
    for end in sample:
        if not 0 < end < len(df):
            continue
        prefix = validate_positions(strategy.signals(df.iloc[:end].copy(), params.copy()), end)
        if not np.array_equal(signal[:end], prefix):
            raise ValueError(f"Future-data check failed at prefix {end} for {params}")
    return signal

def run(df, pos_target, cost, start=0, end=None):
    """Fixed entry notional. A flat start and forced final exit in each evaluation slice."""
    if end is None:
        end = len(df)
    if not 0 <= start < end <= len(df) or not np.isfinite(cost) or cost < 0:
        raise ValueError("Invalid interval or cost")
    signal = validate_positions(pos_target, len(df))
    # A signal at the prior close can trade at the next open. No earlier P&L enters this slice.
    pos = (signal[start-1:end-1] if start else np.r_[0., signal[:end-1]])
    o, c, rates = (df[k].to_numpy(float)[start:end] for k in ("open", "close", "funding"))
    if not (np.isfinite(o).all() and np.isfinite(c).all() and np.isfinite(rates).all()
            and (o>0).all() and (c>0).all()):
        raise ValueError("Invalid bar prices or funding")
    turn = pos != np.r_[0.,pos[:-1]]
    last = np.maximum.accumulate(np.where(turn,np.arange(len(pos)),0))
    qty = pos / o[last]
    prev = np.r_[0.,qty[:-1]]
    # An existing position owns the overnight gap and the opening funding event.
    # A reversal pays for closing the old position and opening a new one.
    price = qty*(c-o) + prev*(o-np.r_[o[0],c[:-1]])
    fund = -prev*o*rates
    net = price + fund - cost*o*np.abs(qty-prev)
    net[-1] -= cost*abs(qty[-1])*c[-1]
    # Independent exit-to-entry arithmetic for each trade. Include funding paid at exit.
    idx = np.flatnonzero(turn)
    entry = idx[pos[idx]!=0]
    exits = np.r_[idx[1:],len(pos)][pos[idx]!=0] if len(idx) else idx
    close = np.r_[o,c[-1]][exits]
    funding = np.r_[0.,np.cumsum(fund)]
    pnl = (qty[entry]*(close-o[entry]) - cost*(1+abs(qty[entry])*close)
           + funding[np.minimum(exits+1,len(pos))]-funding[entry+1])
    if not np.isclose(pnl.sum(),net.sum(),atol=1e-10,rtol=1e-10):
        raise ArithmeticError("Trade and bar ledgers disagree")
    return net, price, fund, list(zip(exits+start,pnl))

def max_dd(x):
    eq = np.r_[0.,np.cumsum(x)]
    return float((np.maximum.accumulate(eq)-eq).max())
