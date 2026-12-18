"""Idea: alts catch up to BTC with a lag. If BTC's last closed hour moved > z·σ and the alt's
residual (alt − beta·BTC, trailing beta) lags it, trade the alt in BTC's direction for `hold` bars."""
import os
import numpy as np
import pandas as pd

PARAMS = {"z": [1.5, 2.0, 2.5], "gap": [0.5, 1.0], "hold": [1, 2]}
_F = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "ideas", "factory", "data", "hourly", "BTCUSDT.npz")
_B = None


def _btc():
    global _B
    if _B is None:
        z = np.load(_F)
        _B = pd.Series(z["close"], index=pd.to_datetime(z["open_ms"], unit="ms", utc=True))
    return _B


def signals(df, p):
    b = np.log(_btc().reindex(df.index)).diff()
    a = np.log(df["close"]).diff()
    cov = (a * b).rolling(168).mean() - a.rolling(168).mean() * b.rolling(168).mean()
    beta = (cov / b.rolling(168).var(ddof=0)).shift(1)
    sd = b.rolling(168).std().shift(1)
    resid = a - beta * b                     # alt shortfall versus its usual response
    big = b.abs() > p["z"] * sd
    lag = (-np.sign(b) * resid) > p["gap"] * sd   # alt under-reacted in BTC's direction
    side = np.sign(b).where(big & lag, 0.0).fillna(0).to_numpy()
    pos = np.zeros(len(df)); left = 0; cur = 0.0
    for i in range(len(df)):
        if side[i] != 0: cur = side[i]; left = p["hold"]
        elif left > 0: left -= 1
        if left == 0: cur = 0.0
        pos[i] = cur
    return pos
