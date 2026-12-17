"""Paired funding audit. Values are fractions of average entry notional per leg."""
from datetime import datetime, timezone
import json, math, statistics
from pathlib import Path

BASE = Path(__file__).resolve().parents[2] / "data"
CACHE = BASE / "carry"
MARKS = BASE / "fundingreview" / "marks"
COINS = "BTC ETH SOL XRP LTC DOGE ADA LINK AVAX DOT".split()
HOUR = 3600000
START = int(datetime(2026, 6, 1, tzinfo=timezone.utc).timestamp()) // 3600
WEEK = 168
STOP = START + 28 * WEEK
OUTPUT = Path(__file__).with_name("matched.json")

def read_rates(rows, stride):
    rates = {}
    for ms, rate, *_ in rows:
        hour, offset = divmod(ms, HOUR)
        if hour < START - WEEK - 1 or hour > STOP:
            continue
        if offset >= 60000 or hour in rates or hour % stride or not math.isfinite(rate):
            raise ValueError(f"invalid funding time or rate {ms}")
        rates[hour] = rate
    return rates

def read_marks(rows):
    prices = {}
    for ms, value in rows:
        hour, offset = divmod(ms, HOUR)
        if offset or hour in prices or not math.isfinite(value) or value <= 0:
            raise ValueError("invalid hour or mark")
        prices[hour] = value
    return prices

def load(coin):
    def read(path):
        return json.loads(path.read_text())
    return (read_rates(read(CACHE / "hl_api" / f"{coin}.json"), 1),
            read_rates(read(CACHE / "bn" / f"{coin}USDT.json"), 8),
            read_marks(read(MARKS / f"{coin}-hl.json")),
            read_marks(read(MARKS / f"{coin}-bn.json")))

def trailing(h, b, t):
    # Leave one entire hour out. At t, neither the t-1 nor t release is used.
    try:
        past = range(t - WEEK - 1, t - 1)
        return math.fsum(h[i] for i in past) - math.fsum(b[i] for i in past if i % 8 == 0)
    except KeyError:
        return None

def choose(panel, t):
    eligible = []
    for coin, (h, b, *_) in panel.items():
        spread = trailing(h, b, t)
        if spread is not None and abs(spread) * 365 / 7 >= .2:
            eligible.append((coin, spread))
    return max(eligible, key=lambda x: abs(x[1]), default=None)

def realized(history, t, sign):
    # sign=+1 means sell Hyperliquid and buy Binance, in equal coin units.
    if sign not in (-1, 1):
        raise ValueError("invalid direction")
    h, b, ph, pb = history
    end = t + WEEK
    after = range(t + 1, end + 1)
    unit = (ph[t] + pb[t]) / 2
    gross = sign * (math.fsum(h[i] * ph[i] for i in after)
                    - math.fsum(b[i] * pb[i] for i in after if i % 8 == 0)) / unit
    basis = sign * ((ph[t] - pb[t]) - (ph[end] - pb[end])) / unit
    costs = (.00055 * (ph[t] + ph[end]) + .00060 * (pb[t] + pb[end])) / unit
    return dict(funding=gross, basis=basis, costs=costs, net=gross+basis-costs,
                twice=gross+basis-2*costs)

def replay(panel):
    weeks, missing = [], []
    for t in range(START, STOP, WEEK):
        choice = choose(panel, t)
        date = datetime.fromtimestamp(t * 3600, timezone.utc).date().isoformat()
        row = dict(date=date, coin=None, funding=0, basis=0, costs=0, net=0, twice=0)
        if choice:
            coin, spread = choice
            row.update(coin=coin, past=spread, short="HL" if spread > 0 else "BN")
            try:
                row.update(realized(panel[coin], t, 1 if spread > 0 else -1))
            except KeyError as err:
                missing.append([date, coin, err.args[0]])
                row = dict(date=date, coin=coin, invalid=True)
        weeks.append(row)
    valid = not missing
    result = dict(weeks=weeks, missing=missing, valid=valid, active=sum(x["coin"] is not None for x in weeks))
    if valid:
        result["mean_bp"] = {k: 10000 * statistics.mean(x[k] for x in weeks)
                             for k in ("funding", "basis", "costs", "net", "twice")}
        result["losses"] = sum(x["net"] < 0 for x in weeks)
        result["best_bp"] = 10000 * max(x["net"] for x in weeks)
        result["worst_bp"] = 10000 * min(x["net"] for x in weeks)
        se = 10000 * statistics.stdev(x["net"] for x in weeks) / math.sqrt(len(weeks))
        result["nominal_ci_bp"] = [result["mean_bp"]["net"] + z * se for z in [-2.05183, 2.05183]]
    return result

def main():
    panel = {k: load(k) for k in COINS}
    context = json.loads((CACHE / "ctx/snapshot.json").read_text())
    names = {s["symbol"]: s for s in context["bnInfo"]["symbols"]}
    minimums = {k: float(next(f["notional"] for f in names[k+"USDT"]["filters"]
                             if f["filterType"] == "MIN_NOTIONAL")) for k in COINS}
    result = dict(unit="rate per average single-leg notional, not bankroll P&L",
                  snapshot=context["stamp"], bnMin=minimums, hlMin=10,
                  feasibleAtOneDollar=[k for k,v in minimums.items() if max(10,v) <= 1],
                  missingPast={k: sum(trailing(v[0],v[1],t) is None
                                      for t in range(START,STOP,WEEK)) for k,v in panel.items()})
    for k,p in [("all",panel),("btc",{"BTC":panel["BTC"]})]:
        result[k] = replay(p)
        print(k,{a:b for a,b in result[k].items() if a != "weeks"})
    OUTPUT.write_text(json.dumps(result, indent=2, allow_nan=False)+"\n")
if __name__ == "__main__":
    main()
