"""Pull public funding history (Hyperliquid hourly, Binance 8h) for BTC/ETH/SOL/HYPE, last N days.
Read-only, <= ~1 req/s per host. Writes data/funding_<venue>_<coin>.json.
Vest has no public funding-history endpoint (/v3/history/funding needs auth); only the live
oneHrFundingRate / cumFunding on /v3/ticker/latest and the public WS ticker.
"""
import json, os, subprocess, sys, time

DAYS = int(sys.argv[1]) if len(sys.argv) > 1 else 90
COINS = ["BTC", "ETH", "SOL", "HYPE"]
os.makedirs("data", exist_ok=True)
now = int(time.time() * 1000)
start = now - DAYS * 86400_000


def get(url, body=None):
    # curl (system CA store); this Python build lacks a CA bundle
    cmd = ["curl", "-s", "-m", "30", "-A", "research-client", url]
    if body:
        cmd += ["-X", "POST", "-H", "Content-Type: application/json", "-d", json.dumps(body)]
    return json.loads(subprocess.run(cmd, capture_output=True, check=True).stdout)


for c in COINS:
    rows, t = [], start
    while t < now:
        page = get("https://api.hyperliquid.xyz/info", {"type": "fundingHistory", "coin": c, "startTime": t})
        if not page:
            break
        rows += page
        nt = page[-1]["time"] + 1
        if nt <= t or len(page) < 2:
            break
        t = nt
        time.sleep(1.0)
    json.dump(rows, open(f"data/funding_hl_{c}.json", "w"))
    print("hl", c, len(rows))

    rows, t = [], start
    while t < now:
        page = get(f"https://fapi.binance.com/fapi/v1/fundingRate?symbol={c}USDT&startTime={t}&limit=1000")
        if not page:
            break
        rows += page
        nt = page[-1]["fundingTime"] + 1
        if len(page) < 1000:
            break
        t = nt
        time.sleep(1.0)
    json.dump(rows, open(f"data/funding_bn_{c}.json", "w"))
    print("bn", c, len(rows))
    time.sleep(1.0)
