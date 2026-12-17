"""Example idea: long when the trend is up (close > long SMA) and a short RSI is oversold;
exit when RSI recovers above an exit level. Hourly bars."""
import numpy as np
import pandas as pd

PARAMS = {"rsi_n": [2, 3, 4], "entry": [5, 10, 15], "exit": [60, 70], "trend": [100, 200]}


def rsi(close, n):
    d = close.diff(); up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    dn = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    return 100 - 100 / (1 + up / dn.replace(0, np.nan))


def signals(df, p):
    c = df["close"]; r = rsi(c, p["rsi_n"]); up = c > c.rolling(p["trend"]).mean()
    pos = np.zeros(len(c)); hold = 0.0
    for i, (ri, ui) in enumerate(zip(r.to_numpy(), up.to_numpy())):
        if hold == 0 and ui and ri < p["entry"]: hold = 1.0
        elif hold == 1 and ri > p["exit"]: hold = 0.0
        pos[i] = hold
    return pos
