"""Yahoo ES=F 1-minute bars, last ~30 days only (public, read-only) -> research/data/extdata/es1m.json {t: close}"""
import json, subprocess, time
now = int(time.time()); out = {}
for a in range(now - 29 * 86400, now, 7 * 86400):
    u = f'https://query1.finance.yahoo.com/v8/finance/chart/ES=F?interval=1m&period1={a}&period2={min(a + 7 * 86400, now)}'
    r = json.loads(subprocess.run(['curl', '-sf', '-A', 'Mozilla/5.0', u], capture_output=True, check=True).stdout)['chart']['result'][0]
    for t, c in zip(r['timestamp'], r['indicators']['quote'][0]['close']):
        if c is not None and t % 60 == 0: out[t] = c
    time.sleep(1)
json.dump(out, open('research/data/extdata/es1m.json', 'w'))
ks = sorted(out); print(len(ks), ks[0], ks[-1])
