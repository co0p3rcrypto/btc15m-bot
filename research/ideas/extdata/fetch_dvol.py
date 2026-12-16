"""Fetch Deribit BTC DVOL 1-minute candles (public, read-only) -> research/data/extdata/dvol.json  [[ms,o,h,l,c],...]"""
import json, time, subprocess
A, B = 1777593600, 1797292800  # 1 May - 15 Dec 2026
U = 'https://www.deribit.com/api/v2/public/get_volatility_index_data?currency=BTC&start_timestamp={}&end_timestamp={}&resolution=60'
rows = {}
t = A
while t < B:
    e = min(t + 60000, B)
    for k in range(6):
        try:
            r = json.loads(subprocess.run(['curl', '-sf', '--max-time', '30', U.format(t * 1000, e * 1000 - 1)], capture_output=True, check=True).stdout); break
        except Exception as ex:
            time.sleep(2 ** k)
    else:
        raise SystemExit('failed ' + str(t))
    for x in r['result']['data']: rows[x[0]] = x
    t = e; time.sleep(0.4)
out = [rows[k] for k in sorted(rows)]
json.dump(out, open('research/data/extdata/dvol.json', 'w'))
print(len(out), out[0][0], out[-1][0])
