"""Idea: when the trailing average funding rate is extreme (crowded longs), go short;
when it is extremely negative (crowded shorts), go long. Hold a fixed number of hours.
Structural story: crowded leverage unwinds. Funding is paid/received by the harness."""
import numpy as np
PARAMS = {"look": [24, 72, 168], "z": [1.5, 2.0, 2.5], "hold": [24, 72]}
def signals(df, p):
    f = df["funding"].rolling(p["look"]).mean()
    z = (f - f.rolling(24 * 90).mean()) / f.rolling(24 * 90).std()
    z = z.to_numpy(); pos = np.zeros(len(z)); h, left = 0.0, 0
    for i, zi in enumerate(z):
        if left > 0: left -= 1
        else: h = 0.0
        if h == 0 and np.isfinite(zi):
            if zi > p["z"]: h, left = -1.0, p["hold"]-1
            elif zi < -p["z"]: h, left = 1.0, p["hold"]-1
        pos[i] = h
    return pos
