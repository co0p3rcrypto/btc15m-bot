"""Long Binance 1-minute history (Jan 2021 - May 2026), before World existed. Public archive only.
Writes research/data/long/{name}.npz with minute-indexed open, close, volume, taker-buy volume (NaN where missing).
python3 research/books/fetch-long.py
"""
import csv, hashlib, io, subprocess, zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
import numpy as np

import sys
RECENT = sys.argv[1:] == ['recent']  # World period: Jun 2026 monthly files plus daily files for December
ROOT = Path('research/data/long' + ('-recent' if RECENT else '')); ROOT.mkdir(parents=True, exist_ok=True)
ORIGIN = int(datetime(2026, 5, 1, tzinfo=timezone.utc).timestamp()) if RECENT else int(datetime(2021, 1, 1, tzinfo=timezone.utc).timestamp())
END = int(datetime(2026, 12, 15, tzinfo=timezone.utc).timestamp()) if RECENT else int(datetime(2026, 6, 1, tzinfo=timezone.utc).timestamp())
N = (END - ORIGIN) // 60
SOURCES = {
    'btc_spot': 'https://data.binance.vision/data/spot/monthly/klines/BTCUSDT/1m/BTCUSDT-1m-',
    'eth_spot': 'https://data.binance.vision/data/spot/monthly/klines/ETHUSDT/1m/ETHUSDT-1m-',
    'btc_perp': 'https://data.binance.vision/data/futures/um/monthly/klines/BTCUSDT/1m/BTCUSDT-1m-',
}
MONTHS = ([f'2026-{m:02d}' for m in range(5, 12)] + [f'2026-12-{d:02d}' for d in range(1, 15)]) if RECENT else \
    [f'{y}-{m:02d}' for y in range(2021, 2027) for m in range(1, 13) if (y, m) < (2026, 6)]

def get(url):
    return subprocess.check_output(['curl', '-fsSL', '--retry', '4', '--max-time', '120', url])

def month(args):
    name, ym = args
    src = SOURCES[name] if len(ym) == 7 else SOURCES[name].replace('/monthly/', '/daily/')
    url = src + ym + '.zip'
    blob = get(url)
    sha = get(url + '.CHECKSUM').decode().split()[0]
    if hashlib.sha256(blob).hexdigest() != sha:
        raise ValueError('Checksum failed ' + url)
    out = []
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        (member,) = z.namelist()
        with z.open(member) as f:
            for row in csv.reader(io.TextIOWrapper(f)):
                if not row[0].isdigit():
                    continue  # futures files carry a header
                ts = int(row[0])
                ts = ts // 1000 if ts < 10**14 else ts // 1_000_000  # spot switched to microseconds in 2025
                out.append((ts, float(row[1]), float(row[4]), float(row[5]), float(row[9])))
    return name, out

def main():
    arrays = {n: np.full((N, 4), np.nan, dtype=np.float64) for n in SOURCES}
    jobs = [(n, ym) for n in SOURCES for ym in MONTHS]
    with ThreadPoolExecutor(8) as pool:
        for i, (name, rows) in enumerate(pool.map(month, jobs)):
            a = arrays[name]
            for ts, o, c, v, tb in rows:
                if ts % 60:
                    raise ValueError('Unaligned minute')
                k = (ts - ORIGIN) // 60
                if 0 <= k < N:
                    a[k] = (o, c, v, tb)
            if i % 20 == 0:
                print(i, len(jobs), flush=True)
    for name, a in arrays.items():
        np.savez_compressed(ROOT / f'{name}.npz', origin=ORIGIN, data=a)
        print(name, 'missing minutes', int(np.isnan(a[:, 1]).sum()), 'of', N)

if __name__ == '__main__':
    main()
