"""Explanatory chart markouts for the fixed 30s forecasts. No P&L or order selection."""
from pathlib import Path
import json
import base64
import numpy as np
from residual import DATA, START, END, combine

LAGS = [0, 1, 3, 5, 10, 15, 30]


def describe(rows):
    v = np.array(rows)
    k = len(v)
    t = {9: 2.306004, 13: 2.178813}[k]
    sem = np.std(v, ddof=1, axis=0)/np.sqrt(k)
    m = np.mean(v, axis=0)
    return {'mean': m.tolist(), 'ci95': [(m-t*sem).tolist(), (m+t*sem).tolist()]}


def study(chart, prediction, a, b, cutoff):
    # Require a common set of chart observations to describe the timing of a change.
    # Missing future marks are never consulted in the simulation of orders.
    rows, weekly, n, available = [], [], 0, 0
    for w in range(a, b):
        forecasts = prediction[w, :, :, 1]
        p = chart[w]
        candidates = np.isfinite(forecasts) & (np.abs(forecasts) >= cutoff)
        selected = candidates & np.isfinite(p).all(axis=2)
        n += int(selected.sum())
        available += int(candidates.sum())
        if not selected.any():
            raise ValueError('Empty diagnostic week')
        signed = np.sign(forecasts[selected])[:, None] * (p[selected] - p[selected][:, :1])
        marks = signed.mean(axis=0)
        rows.append(marks)
        weekly.append(float(marks[-1] - marks[LAGS.index(5)]))
    return dict(observations=n, signals=available, afterFive=describe(weekly),
                positiveAfterFive=int(np.count_nonzero(np.array(weekly) > 0)),
                fromDecision=describe(rows))


def main():
    charts = combine('world1s')
    tape = np.array([np.frombuffer(base64.b64decode(charts[t]), dtype='<i2')
                     for t in range(START, END, 900)]).astype(float).reshape(26, 672, 601) / 10000
    tape[(tape <= 0) | (tape >= 1)] = np.nan
    ticks = np.arange(60, 501, 10)[:, None] + LAGS
    chart = tape[:, :, ticks]
    pred = np.fromfile(DATA / 'exit-predictions.f32', dtype='<f4').reshape(26, 672, 45, 3)
    np.testing.assert_allclose(chart[..., 0], pred[..., 0], atol=1e-7)
    if np.any(np.isfinite(pred[:4, :, :, 1:])):
        raise ValueError('Leaked forecast')
    out = {'measure': 'signed chart change per share, equal weight per week, no costs or fills',
           'seconds': LAGS, 'forecastHorizon': 30}
    for name, a, b in [('design', 4, 13), ('later', 13, 26)]:
        out[name] = {label: study(chart, pred, a, b, threshold) for label, threshold in
                     [('all', 0), ('absoluteForecastAtLeastOneCent', .01)]}
        for label, result in out[name].items():
            print(name, label, result['observations'], result['fromDecision']['mean'], result['afterFive'])
    Path('research/books/decay.json').write_text(json.dumps(out, allow_nan=False, indent=2)+'\n')


if __name__ == '__main__':
    main()
