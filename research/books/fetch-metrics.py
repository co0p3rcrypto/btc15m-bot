"""Create a five-minute grid of public BTC positioning without backfilling holes."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
import numpy as np
from public_archive import BASE, ROOT, verified_csv

FIRST, LAST = date(2026, 6, 7), date(2026, 12, 14)
ORIGIN = int(datetime(2026, 6, 7, tzinfo=timezone.utc).timestamp())
DAYS = (LAST - FIRST).days + 1
FIELDS = ('sum_open_interest', 'sum_toptrader_long_short_ratio', 'count_long_short_ratio')


def daily(day):
    url = f'{BASE}daily/metrics/BTCUSDT/BTCUSDT-metrics-{day}.zip'
    rows = verified_csv(url)
    header = next(rows)
    idx = [header.index(f) for f in FIELDS]
    grid = {}
    for row in rows:
        at = datetime.fromisoformat(row[0]).replace(tzinfo=timezone.utc)
        ts = int(at.timestamp())
        if at.date() != day or row[1] != 'BTCUSDT' or (ts - ORIGIN) % 300:
            raise ValueError('Unexpected positioning record')
        key = (ts - ORIGIN) // 300
        values = tuple(float(row[i]) if row[i] else np.nan for i in idx)
        grid[key] = None if key in grid and grid[key] != values else values
    return grid


def main():
    table = np.full((DAYS * 288, 3), np.nan, dtype='<f8')
    conflicts = 0
    with ThreadPoolExecutor(max_workers=2) as executor:
        for i, grid in enumerate(executor.map(daily, (FIRST + timedelta(days=j) for j in range(DAYS)))):
            for k, v in grid.items():
                if v is None:
                    conflicts += 1
                else:
                    table[k] = v
            if (i+1) % 25 == 0:
                print('Verified days', i+1, flush=True)
    table[(table <= 0) | ~np.isfinite(table)] = np.nan
    table.tofile(ROOT / 'metrics.f64')
    print('Days', DAYS, 'conflicting rows', conflicts, 'missing by column', np.isnan(table).sum(0))


if __name__ == '__main__':
    main()
