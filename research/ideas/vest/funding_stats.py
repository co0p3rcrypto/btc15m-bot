"""Annualised funding stats for HL (hourly) and Binance (8h/4h), and HL-vs-Binance carry.
Binance rates are spread evenly across their interval to get an hourly series.
"""
import json, statistics as S

COINS = ["BTC", "ETH", "SOL", "HYPE"]
H = 24 * 365


def hourly_bn(rows):
    rows = sorted(rows, key=lambda r: r["fundingTime"])
    out = {}
    for prev, cur in zip(rows, rows[1:]):
        hrs = round((cur["fundingTime"] - prev["fundingTime"]) / 3600_000) or 8
        r = float(cur["fundingRate"]) / hrs
        for k in range(hrs):
            out[(cur["fundingTime"] // 3600_000) - k] = r
    return out


for c in COINS:
    hl = {r["time"] // 3600_000: float(r["fundingRate"]) for r in json.load(open(f"data/funding_hl_{c}.json"))}
    bn = hourly_bn(json.load(open(f"data/funding_bn_{c}.json")))
    ks = sorted(set(hl) & set(bn))
    d = [hl[k] - bn[k] for k in ks]
    # daily means of the diff, sign flips
    days = {}
    for k, v in zip(ks, d):
        days.setdefault(k // 24, []).append(v)
    dm = [S.mean(v) for _, v in sorted(days.items())]
    flips = sum(1 for a, b in zip(dm, dm[1:]) if (a > 0) != (b > 0))
    wk = [S.mean(dm[i:i + 7]) for i in range(0, len(dm) - 6, 7)]
    print(f"{c}: n={len(ks)}h  HL mean {S.mean(hl[k] for k in ks)*H*100:6.2f}%/yr  BN mean {S.mean(bn[k] for k in ks)*H*100:6.2f}%/yr  "
          f"HL-BN mean {S.mean(d)*H*100:6.2f}%/yr  |HL-BN| hourly median {S.median(abs(x) for x in d)*H*100:5.2f}%/yr  "
          f"daily-sign flips {flips}/{len(dm)-1}  pos days {sum(x>0 for x in dm)}/{len(dm)}  "
          f"weekly means %/yr: {[round(x*H*100,1) for x in wk]}")
    hlv = [hl[k] for k in ks]
    print(f"     HL share of hours at baseline 0.00125%/h: {sum(abs(x-0.0000125)<1e-9 for x in hlv)/len(hlv):.2f}; "
          f"BN share at 0.01%/8h baseline: {sum(abs(bn[k]*8-0.0001)<1e-8 for k in ks)/len(ks):.2f}")
