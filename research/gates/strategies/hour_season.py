"""Idea: intraday seasonality estimated only from the trailing `look` days. At each closed bar, look up
the mean return of the NEXT clock hour over past days; trade it for one bar if its trailing t-stat clears `t`."""
import numpy as np
import pandas as pd

PARAMS = {"look": [30, 60, 120], "t": [2.0, 2.5, 3.0]}


def signals(df, p):
    r = np.log(df["close"]).diff()            # return of bar i (open i-1 close -> close i), known at close i
    hr = df.index.hour.to_numpy()
    rr = r.to_numpy(); n = len(rr); pos = np.zeros(n)
    by = {h: [] for h in range(24)}
    for i in range(n):
        if not np.isnan(rr[i]): by[hr[i]].append(rr[i])
        nh = (hr[i] + 1) % 24                  # next bar's hour: position applied at next open
        xs = by[nh][-p["look"]:]
        if len(xs) >= p["look"]:
            m = np.mean(xs); s = np.std(xs, ddof=1)
            tt = m / (s / np.sqrt(len(xs))) if s > 0 else 0
            if tt > p["t"]: pos[i] = 1.0
            elif tt < -p["t"]: pos[i] = -1.0
    return pos
