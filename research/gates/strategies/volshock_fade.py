"""Idea: an hourly move that is large versus trailing volatility AND comes on abnormal volume
is liquidation/forced flow; fade it for h hours. All inputs are trailing and use only closed bars."""
import numpy as np
import pandas as pd

PARAMS = {"z": [2.5, 3.0, 3.5], "vmult": [2.0, 3.0], "hold": [2, 4, 8], "win": [168]}


def signals(df, p):
    c = df["close"]; r = np.log(c).diff()
    sd = r.rolling(p["win"]).std().shift(1)
    vmed = df["quote_vol"].rolling(p["win"]).median().shift(1)
    shock = (r.abs() > p["z"] * sd) & (df["quote_vol"] > p["vmult"] * vmed)
    side = (-np.sign(r)).where(shock, 0.0).to_numpy()
    pos = np.zeros(len(c)); left = 0; cur = 0.0
    for i in range(len(c)):
        if side[i] != 0: cur = side[i]; left = p["hold"]
        elif left > 0: left -= 1
        if left == 0: cur = 0.0
        pos[i] = cur
    return pos
