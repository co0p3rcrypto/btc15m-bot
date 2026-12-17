"""Idea: go long on a close above the N-hour high, short below the N-hour low; exit on the
opposite M-hour extreme. Classic trend following."""
import numpy as np
PARAMS = {"n": [48, 168, 336], "m": [24, 72]}
def signals(df, p):
    c = df["close"].to_numpy(); hi = df["high"].rolling(p["n"]).max().shift(1).to_numpy(); lo = df["low"].rolling(p["n"]).min().shift(1).to_numpy()
    xhi = df["high"].rolling(p["m"]).max().shift(1).to_numpy(); xlo = df["low"].rolling(p["m"]).min().shift(1).to_numpy()
    pos = np.zeros(len(c)); h = 0.0
    for i in range(len(c)):
        if h == 0:
            if c[i] > hi[i]: h = 1.0
            elif c[i] < lo[i]: h = -1.0
        elif h == 1 and c[i] < xlo[i]: h = 0.0
        elif h == -1 and c[i] > xhi[i]: h = 0.0
        pos[i] = h
    return pos
