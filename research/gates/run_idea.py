"""One-command validation for a trading idea: parameter search, costs, walk-forward,
block bootstrap, Monte Carlo drawdown, parameter plateau, profit source, deflated Sharpe,
then nine fixed gates -> CANDIDATE / REVIEW / REJECT and an HTML dashboard.

Our own implementation of a standard method (no third-party code).
Usage:
  python3 -I run_idea.py --strategy strategies/rsi2_pullback.py --npz BTCUSDT
  python3 -I run_idea.py --strategy strategies/x.py --csv data/file.csv [--cost 0.00065]

Strategy file contract:
  PARAMS = {"name": [values, ...], ...}       # every value combination is searched
  def signals(df, p) -> numpy array of target position in {-1, 0, 1} per bar,
      decided with information up to and including that bar's close.
      The harness applies it at the NEXT open. Prefix checks catch some lookahead errors.
  optional COST_PER_SIDE = 0.00065            # fraction of notional per side
"""
import argparse, importlib.util, itertools, json, math, os, sys, time
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from gates import verdict
from engine import checked_signals, funding_at_open, raw_funding, run, max_dd

FACTORY = os.path.join(HERE, "..", "ideas", "factory", "data", "hourly")


# ----------------------------------------------------------------------------- data
def load_data(args):
    if args.npz:
        z = np.load(os.path.join(FACTORY, f"{args.npz}.npz"))
        if "missing" in z.files and np.asarray(z["missing"],bool).any():
            raise ValueError("Hourly grid includes missing bars")
        df = pd.DataFrame({k: z[k] for k in ["open", "high", "low", "close", "base_vol", "quote_vol", "taker_buy_quote", "trades"]})
        df.index = pd.to_datetime(z["open_ms"], unit="ms", utc=True)
        df = df.rename(columns={"base_vol": "volume"})
        raw = os.path.join(FACTORY, "..", "raw")
        df["funding"] = funding_at_open(z["open_ms"], raw_funding(raw, args.npz))
        return df
    df = pd.read_csv(args.csv)
    tcol = [c for c in df.columns if c.lower() in ("timestamp", "time", "date", "datetime")][0]
    df.index = pd.to_datetime(df[tcol], utc=True)
    df.columns = [c.lower() for c in df.columns]
    if "funding" not in df: df["funding"] = 0.0
    if df.index.has_duplicates or df.index.hasnans:
        raise ValueError("Missing or duplicate bar timestamps")
    return df.sort_index()


def bars_per_year(idx):
    dt = idx.to_series().diff().dt.total_seconds().median()
    return 365 * 86400 / dt


# ------------------------------------------------------------------------ backtest
def pnls(trades, after=0):
    return np.array([t[1] for t in trades if t[0] > after])


def sharpe(x, bpy):
    x = np.asarray(x); s = x.std()
    return float(x.mean() / s * math.sqrt(bpy)) if s > 0 else 0.0


def pf(tr):
    g, l = tr[tr > 0].sum(), -tr[tr < 0].sum()
    return float(g / l) if l > 0 else (float("inf") if g > 0 else 0.0)


def norm_cdf(z): return 0.5 * (1 + math.erf(z / math.sqrt(2)))


def deflated_sr(sr_per_bar, n_obs, skew, kurt, n_trials, var_sr):
    emc = 0.5772156649
    from statistics import NormalDist
    nd = NormalDist()
    sr0 = math.sqrt(max(var_sr, 1e-12)) * ((1 - emc) * nd.inv_cdf(1 - 1 / max(n_trials, 2)) + emc * nd.inv_cdf(1 - 1 / (max(n_trials, 2) * math.e)))
    den = math.sqrt(max(1e-12, 1 - skew * sr_per_bar + (kurt - 1) / 4 * sr_per_bar ** 2))
    return norm_cdf((sr_per_bar - sr0) * math.sqrt(n_obs - 1) / den)


# ------------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--strategy", required=True)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--csv"); g.add_argument("--npz")
    ap.add_argument("--cost", type=float, default=None)
    ap.add_argument("--oos", type=float, default=0.3, help="final fraction held out")
    ap.add_argument("--wf", type=int, default=8, help="walk-forward test windows")
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()
    rng = np.random.default_rng(args.seed)

    spec = importlib.util.spec_from_file_location("strat", args.strategy)
    S = importlib.util.module_from_spec(spec); spec.loader.exec_module(S)
    cost = args.cost if args.cost is not None else getattr(S, "COST_PER_SIDE", 0.00065)
    df = load_data(args); bpy = bars_per_year(df.index)
    n = len(df); cut = int(n * (1 - args.oos))
    keys = list(S.PARAMS); grid = [dict(zip(keys, v)) for v in itertools.product(*[S.PARAMS[k] for k in keys])]

    if not grid or min(n-cut, cut) < 10 or not 1 <= args.wf <= int(.3*n):
        raise ValueError("Insufficient data, empty grid or invalid test window")
    name = os.path.splitext(os.path.basename(args.strategy))[0]
    tag = args.npz or os.path.splitext(os.path.basename(args.csv))[0]
    outdir = os.path.join(HERE, "reports", f"{name}_{tag}")
    os.makedirs(outdir, exist_ok=True)
    edges = np.linspace(int(n * 0.3), n, args.wf + 1).astype(int)
    # 1. parameter search on the design slice only
    res = []
    for p in grid:
        try:
            sig = checked_signals(S, df, p, [cut, *edges[:-1]])
        except ValueError as err:
            # Invalidate any prior report for a strategy that failed the timing check.
            from html import escape
            message = str(err)
            with open(os.path.join(outdir,"result.json"),"w") as f:
                json.dump({"verdict":"INVALID","reason":message},f,indent=2)
            with open(os.path.join(outdir,"DASHBOARD.html"),"w") as f:
                f.write("<!doctype html><meta charset=utf-8><h2>INVALID</h2><p>"+escape(message)+"</p>")
            print(f"{name} on {tag} INVALID — {message}")
            raise SystemExit(2)
        design = run(df, sig, cost, 0, cut)[0]
        res.append({"p": p, "sig": sig, "is_sr": sharpe(design, bpy), "is_net": design})
    best = max(res, key=lambda r: r["is_sr"])
    net, price, fund, tl = run(df, best["sig"], cost)
    trades = pnls(tl)
    oos, _, _, trades_out = run(df, best["sig"], cost, cut)
    oos_tr = pnls(trades_out)
    oos_tr2 = pnls(run(df, best["sig"], 2*cost, cut)[3])

    # 2. independent flat-start rolling train and test paths, with both costs.
    wf = []
    for a, b in zip(edges[:-1], edges[1:]):
        tr0 = max(0, a - 3 * (b - a))
        training = [run(df, r["sig"], cost, tr0, a)[0] for r in res]
        j = max(range(len(res)), key=lambda i: sharpe(training[i], bpy))
        test = run(df, res[j]["sig"], cost, a, b)[0]
        wf.append({"train": float(training[j].mean() * bpy), "test": float(test.mean() * bpy), "p": res[j]["p"]})
    wf_pos = float(np.mean([w["test"] > 0 for w in wf]))
    mtrain = np.mean([w["train"] for w in wf])
    wf_eff = float(np.mean([w["test"] for w in wf]) / mtrain) if mtrain > 0 else -1.0

    # 3. block bootstrap of daily OOS returns
    day = pd.Series(oos, index=df.index[cut:]).resample("1D").sum().to_numpy()
    blk = 10; boots = []
    for _ in range(2000):
        starts = rng.integers(0, len(day), size=math.ceil(len(day)/blk))
        s = day[((starts[:, None]+np.arange(blk)) % len(day)).ravel()[:len(day)]]
        boots.append(s.mean() / s.std() if s.std() > 0 else 0)
    boot_pos = float(np.mean(np.array(boots) > 0))

    # 4. Monte Carlo drawdown of reshuffled trades (all trades, position = 100% notional)
    dds = [max_dd(rng.permutation(trades)) for _ in range(2000)] if len(trades) else [0]
    mc95 = float(np.percentile(dds, 95))

    # 5. plateau: one-step neighbours, OOS Sharpe > 0
    def neighbours(p):
        out = []
        for k in keys:
            vals = S.PARAMS[k]; i = vals.index(p[k])
            for j in (i - 1, i + 1):
                if 0 <= j < len(vals): q = dict(p); q[k] = vals[j]; out.append(q)
        return out
    nb = neighbours(best["p"]); look = {json.dumps(r["p"], sort_keys=True): r for r in res}
    nb_ok = [sharpe(run(df, look[json.dumps(q, sort_keys=True)]["sig"], cost, cut)[0], bpy) > 0 for q in nb]
    plateau = float(np.mean(nb_ok)) if nb_ok else 0.0

    # 6. profit source
    tot_price, tot_fund = price.sum(), fund.sum()
    src = float(tot_price / (abs(tot_price) + abs(tot_fund))) if (abs(tot_price) + abs(tot_fund)) > 0 else 0.0

    # 7. deflated Sharpe over all configs (design slice)
    srs = np.array([r["is_net"].mean() / r["is_net"].std() if r["is_net"].std() > 0 else 0 for r in res])
    x = best["is_net"]; sk = float(pd.Series(x).skew()); ku = float(pd.Series(x).kurt() + 3)
    dsr = deflated_sr(float(x.mean() / x.std()) if x.std() > 0 else 0, len(x), sk, ku, len(grid), float(srs.var()))

    m = {"trades": int(len(trades)), "oos_sharpe": sharpe(oos, bpy), "oos_pf": pf(oos_tr), "oos_trades": int(len(oos_tr)),
         "pf_2x_cost": pf(oos_tr2), "wf_pos": wf_pos, "wf_eff": wf_eff, "boot_pos": boot_pos, "mc_dd95": mc95,
         "plateau": plateau, "profit_from_price": src, "dsr": dsr, "configs": len(grid), "best": best["p"],
         "is_sharpe": best["is_sr"], "full_net": float(net.sum()), "bars": n, "cost_side": cost,
         "period": [str(df.index[0]), str(df.index[-1])], "oos_start": str(df.index[cut])}
    rows, v = verdict(m)
    m["oos_net"] = float(oos.sum())
    m["funding_input"] = "published events" if args.npz else "CSV opening events or zero"
    m["prefix_diagnostic"] = "passed sampled truncations"
    json.dump({"metrics": m, "gates": rows, "verdict": v, "walkforward": wf}, open(os.path.join(outdir, "result.json"), "w"), indent=1, default=str)
    write_dashboard(os.path.join(outdir, "DASHBOARD.html"), name, tag, m, rows, v, np.r_[best["is_net"],oos], df.index, cut, df["close"].to_numpy())
    print(f"{name} on {tag}: {v}")
    for r in rows: print(f"  {r['status']:5} {r['gate']:22} {r['value']}")
    print("report:", outdir)


def write_dashboard(path, name, tag, m, rows, v, net, idx, cut, close):
    eq = np.cumsum(net); bh = close / close[0] - 1
    k = max(1, len(eq) // 800); e, b = eq[::k], bh[::k]
    lo, hi = min(e.min(), b.min()), max(e.max(), b.max()); W, H = 900, 260
    def pts(a): return " ".join(f"{i * W / (len(a) - 1):.1f},{H - (y - lo) / (hi - lo + 1e-12) * H:.1f}" for i, y in enumerate(a))
    cx = cut / len(eq) * W
    col = {"PASS": "#2e7d32", "WARN": "#b26a00", "FAIL": "#c62828"}
    trs = "".join(f"<tr><td>{r['gate']}</td><td>{r['rule']}</td><td>{r['value']}</td><td style='color:{col[r['status']]};font-weight:600'>{r['status']}</td></tr>" for r in rows)
    html = f"""<!doctype html><meta charset=utf-8><title>{name} · {tag}</title>
<style>body{{font:14px system-ui;margin:24px;max-width:960px}}td,th{{padding:4px 10px;border-bottom:1px solid #ddd;text-align:left}}</style>
<h2>{name} · {tag} — <span style="color:{col['PASS' if v=='CANDIDATE' else 'WARN' if v=='REVIEW' else 'FAIL']}">{v}</span></h2>
<p>{m['period'][0][:10]} → {m['period'][1][:10]} · {m['bars']} bars · cost {m['cost_side']*100:.3f}%/side · best params {m['best']} of {m['configs']} configs · out-of-sample from {m['oos_start'][:10]}</p>
<svg width="{W}" height="{H}" style="border:1px solid #eee"><line x1="{cx}" y1="0" x2="{cx}" y2="{H}" stroke="#999" stroke-dasharray="4"/>
<polyline fill="none" stroke="#bbb" points="{pts(b)}"/><polyline fill="none" stroke="#1565c0" stroke-width="1.5" points="{pts(e)}"/></svg>
<p style="color:#666">Blue shows net P&amp;L per unit of entry notional. The strategy resets flat at the dashed test boundary. Grey shows gross buy and hold.</p>
<table><tr><th>Gate</th><th>Rule</th><th>Value</th><th></th></tr>{trs}</table>
<p style="color:#666">Historical simulation with costs. Not a prediction.</p>"""
    open(path, "w").write(html)


if __name__ == "__main__":
    main()
