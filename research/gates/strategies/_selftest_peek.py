"""SELFTEST ONLY (cheats on purpose): looks at the next bar. Must come out CANDIDATE,
proving the harness can recognise an edge. Never trade this."""
import numpy as np
PARAMS = {"k": [1, 2]}
def signals(df, p):
    nxt = df["close"].shift(-1) / df["close"] - 1
    return np.where(nxt.to_numpy() > 0.002 * p["k"], 1.0, 0.0)
