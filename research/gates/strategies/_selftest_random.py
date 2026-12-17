"""SELFTEST ONLY: random entries. Must come out REJECT."""
import numpy as np
PARAMS = {"seed": [1, 2, 3, 4]}
def signals(df, p):
    r = np.random.default_rng(p["seed"]).random(len(df))
    pos = np.zeros(len(df)); h = 0.0
    for i, x in enumerate(r):
        if x < 0.01: h = 1.0 - h
        pos[i] = h
    return pos
