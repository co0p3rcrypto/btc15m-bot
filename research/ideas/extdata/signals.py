"""Frozen signals per PREREG.md for all 26 weeks (features only; no World data read).
python3 research/ideas/extdata/signals.py -> research/data/extdata/features-all.json"""
import json, sys
import numpy as np
sys.path.insert(0, 'research/ideas/extdata')
from features import build
START, END = 1781512200, 1797237000
ts = list(range(START, END, 900))
F60, F300 = build(ts, 60), build(ts, 300)
f = lambda v: None if not np.isfinite(v) else float(v)
out = {t: {'dprem15': f(a), 'dacctls60': f(b), 'ivrv30': f(c)} for t, a, b, c in zip(ts, F60['dprem15'], F60['dacctls60'], F300['ivrv30'])}
json.dump(out, open('research/data/extdata/features-all.json', 'w'))
print(len(out), {k: sum(v[k] is not None for v in out.values()) for k in ('dprem15', 'dacctls60', 'ivrv30')})
