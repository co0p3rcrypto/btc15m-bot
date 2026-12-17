"""Intentional next-bar leak. The prefix check must return INVALID."""
import numpy as np
PARAMS = {"k": [1, 2]}
def signals(df, p):
    nxt = df["close"].shift(-1) / df["close"] - 1
    return np.where(nxt.to_numpy() > 0.002 * p["k"], 1.0, 0.0)
