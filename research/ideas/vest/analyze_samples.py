"""Analyse 1 s samples from sampler.mjs.
- Vest spread, book depth cost ($10k/$50k VWAP vs own mid)
- Vest mid vs reference mid (Binance, HL) basis distribution
- 'Lag edge': buy Vest at ask / sell at reference bid (and reverse) in bps, net of Vest taker 1 bp and
  reference taker (HL 4.5 bp, Binance 5 bp base tier) -> counts of positive-edge seconds
- lead/lag: correlation of 1 s Vest mid returns with lagged reference mid returns
- Vest funding during window (oneHrFundingRate, cumFunding drift)
Usage: python3 -I analyze_samples.py data/samples_*.jsonl
"""
import json, sys, statistics as S

FILE = sys.argv[1]
ASSETS = ["BTC", "ETH", "SOL", "HYPE"]
VEST_TAKER, HL_TAKER, BN_TAKER = 1.0, 4.5, 5.0
rows, tick = [], []
for line in open(FILE):
    r = json.loads(line)
    (rows if r["kind"] == "s" else tick).append(r)
print(f"samples {len(rows)} ({(rows[-1]['t']-rows[0]['t'])/60000:.1f} min), vest REST ticker snapshots {len(tick)}")


def q(xs, ps=(0.01, 0.05, 0.5, 0.95, 0.99)):
    xs = sorted(xs)
    return " ".join(f"p{int(p*100)}={xs[min(len(xs)-1,int(p*len(xs)))]:+.2f}" for p in ps)


def corr(a, b):
    ma, mb = S.mean(a), S.mean(b)
    num = sum((x - ma) * (y - mb) for x, y in zip(a, b))
    den = (sum((x - ma) ** 2 for x in a) * sum((y - mb) ** 2 for y in b)) ** 0.5
    return num / den if den else float("nan")


for a in ASSETS:
    R = [r[a] for r in rows if all(k in r[a] for k in ("vb", "va", "bb", "ba", "hb", "ha")) and r[a]["vage"] < 5000 and r[a]["hage"] < 5000 and r[a]["bage"] < 5000]
    if not R:
        print(a, "no data"); continue
    vm = [(x["vb"] + x["va"]) / 2 for x in R]
    bm = [(x["bb"] + x["ba"]) / 2 for x in R]
    hm = [(x["hb"] + x["ha"]) / 2 for x in R]
    vs = [(x["va"] - x["vb"]) / m * 1e4 for x, m in zip(R, vm)]
    hs = [(x["ha"] - x["hb"]) / m * 1e4 for x, m in zip(R, hm)]
    bs = [(x["ba"] - x["bb"]) / m * 1e4 for x, m in zip(R, bm)]
    print(f"\n== {a}  n={len(R)}")
    print(f"  spread bps  Vest median {S.median(vs):.2f}  HL {S.median(hs):.2f}  Binance {S.median(bs):.2f}")
    for u in ("10k", "50k"):
        c = [((x[f"vbuy{u}"] - x[f"vsell{u}"]) / 2) / m * 1e4 for x, m in zip(R, vm) if x.get(f"vbuy{u}") and x.get(f"vsell{u}")]
        h = [((x[f"hbuy{u}"] - x[f"hsell{u}"]) / 2) / m * 1e4 for x, m in zip(R, hm) if x.get(f"hbuy{u}") and x.get(f"hsell{u}")]
        if c: print(f"  half-spread incl. impact ${u}: Vest median {S.median(c):.2f} bps (fill {len(c)}/{len(R)})  HL {S.median(h):.2f} bps" if h else f"  ${u}: Vest {S.median(c):.2f}")
    for name, ref, rb, ra, tk in (("HL", hm, "hb", "ha", HL_TAKER), ("Binance", bm, "bb", "ba", BN_TAKER)):
        basis = [(v - r) / r * 1e4 for v, r in zip(vm, ref)]
        # buy Vest at ask, sell ref at bid ; sell Vest at bid, buy ref at ask (gross, then net of both takers)
        e1 = [(x[rb] - x["va"]) / x["va"] * 1e4 for x in R]
        e2 = [(x["vb"] - x[ra]) / x[ra] * 1e4 for x in R]
        best = [max(p, s) for p, s in zip(e1, e2)]
        net = [b - VEST_TAKER - tk for b in best]
        # demeaned (static basis removed): a lag trader only profits from deviations, then must close later
        mb = S.median(basis)
        dev = [abs(b - mb) for b in basis]
        print(f"  Vest mid - {name} mid (bps): {q(basis)}  mean {S.mean(basis):+.2f}")
        print(f"    best crossing edge gross: {q(best)} ; >0 in {sum(b>0 for b in best)/len(best):.1%} s; "
              f"net of takers (Vest {VEST_TAKER}+{name} {tk}) >0 in {sum(n>0 for n in net)} s, max net {max(net):+.2f}")
        print(f"    |basis - median basis| p50 {S.median(dev):.2f} p95 {sorted(dev)[int(.95*len(dev))]:.2f} p99 {sorted(dev)[int(.99*len(dev))]:.2f} max {max(dev):.2f}; "
              f"seconds with deviation > Vest half-spread+{VEST_TAKER}bp+ref half-spread+{tk}bp: "
              f"{sum(d > (vs_/2 + VEST_TAKER + 0.5 + tk) for d, vs_ in zip(dev, vs))}")
        rv = [vm[i] / vm[i-1] - 1 for i in range(1, len(vm))]
        rr = [ref[i] / ref[i-1] - 1 for i in range(1, len(ref))]
        cc = {L: corr(rv[L:], rr[:len(rr)-L]) if L else corr(rv, rr) for L in (0, 1, 2, 3, 5)}
        cr = {L: corr(rr[L:], rv[:len(rv)-L]) for L in (1, 2)}
        print(f"    corr(Vest ret_t, {name} ret_t-L): " + " ".join(f"L{L}={v:.2f}" for L, v in cc.items()) +
              "  | reverse (ref lags Vest): " + " ".join(f"L{L}={v:.2f}" for L, v in cr.items()))

print("\n== Vest funding during window")
for a in ASSETS:
    f = [r[a]["vf"] for r in rows if "vf" in r[a]]
    cum = [(r["t"], r[a]["vcum"]) for r in rows if "vcum" in r[a]]
    idx = [(r[a]["vmark"] - r[a]["vidx"]) / r[a]["vidx"] * 1e4 for r in rows if "vidx" in r[a] and r[a].get("vidx")]
    if f:
        print(f"  {a}: oneHrFundingRate min {min(f)*1e2:+.5f}% max {max(f)*1e2:+.5f}% last {f[-1]*1e2:+.5f}%/h "
              f"=> annualised last {f[-1]*24*365*100:+.1f}%/yr ; mark-index median {S.median(idx):+.2f} bps ; "
              f"cumFunding {cum[0][1]:.4f} -> {cum[-1][1]:.4f}")

# ---- Vest-only lag trade: after a Binance 1 s move of >= X bps, does Vest's mid follow over the next 1-3 s
# by more than a Vest round trip (cross spread + 2 x 1 bp taker)?
print("\n== Vest-only lag trade (signal: Binance mid 1 s return; payoff: Vest executable round trip over next k s)")
for a in ASSETS:
    R = [r[a] for r in rows]
    ok = [i for i in range(1, len(R) - 3) if all("vb" in R[j] and "bb" in R[j] for j in (i - 1, i, i + 1, i + 3))]
    for X in (2, 4, 6):
        pnl = {1: [], 3: []}
        for i in ok:
            bm0 = (R[i-1]["bb"] + R[i-1]["ba"]) / 2; bm1 = (R[i]["bb"] + R[i]["ba"]) / 2
            mv = (bm1 / bm0 - 1) * 1e4
            if abs(mv) < X: continue
            s = 1 if mv > 0 else -1
            entry = R[i]["va"] if s > 0 else R[i]["vb"]
            for k in (1, 3):
                ex = R[i+k]["vb"] if s > 0 else R[i+k]["va"]
                pnl[k].append(s * (ex / entry - 1) * 1e4 - 2 * VEST_TAKER)
        if pnl[1]:
            print(f"  {a} |bn move|>={X}bp: n={len(pnl[1])}  net bps/trade exit+1s mean {S.mean(pnl[1]):+.2f} (win {sum(p>0 for p in pnl[1])/len(pnl[1]):.0%})  exit+3s mean {S.mean(pnl[3]):+.2f} (win {sum(p>0 for p in pnl[3])/len(pnl[3]):.0%})")
        else:
            print(f"  {a} |bn move|>={X}bp: n=0")
