#!/usr/bin/env python3
"""One-time holdout evaluation (2025-07-01 .. 2026-11-30) of the groups that
screen.py fixed before any holdout bar was read (H1 survivors, H2 random 500,
H3 G1-G5 passers, H4 best non-survivors if H1 is empty).

Guard: the first run writes data/cache/HOLDOUT_TOUCHED with the SHA-256 of
screen.json. A later run is allowed only as a deterministic replay of the same
selection (same screen.json hash); a changed selection is refused.

Run:  python3 -I -B holdout.py
Out:  data/cache/holdout.json
"""
import os
import sys
import json
import math
import hashlib
from datetime import datetime, timezone

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np  # noqa: E402
import fflib as F  # noqa: E402


def sha256(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def window_metrics(pos, rmf, a, b, cost=F.COST_SIDE):
    h = F.hourly_net(pos, rmf, a, b, cost)
    daily = h.reshape(-1, 24).sum(axis=1)
    tp = F.trade_pnls(pos, rmf, a, b, cost)
    m = {"sharpe": float(F.ann_sharpe(daily)), "ann_return_additive": float(daily.mean() * 365),
         "trades": int(F.n_trades(pos, a, b)), "profit_factor": F.profit_factor(tp),
         "exposure": float(np.count_nonzero(pos[a - 1:b - 1]) / (b - a)),
         "daily_sd": float(daily.std(ddof=1))}
    m.update(F.compounded_stats(h))
    return m, daily


def alpha_beta(s, u):
    if s.std() == 0:
        return {"beta": 0.0, "alpha_ann": 0.0, "alpha_t": 0.0}
    beta = float(np.cov(s, u, ddof=1)[0, 1] / np.var(u, ddof=1))
    resid = s - beta * u
    a = resid.mean()
    se = resid.std(ddof=2) / math.sqrt(len(s))
    return {"beta": beta, "alpha_ann": float(a * 365), "alpha_t": float(a / se) if se > 0 else 0.0}


def spearman(x, y):
    x, y = np.asarray(x), np.asarray(y)
    rx = np.argsort(np.argsort(x)).astype(float)
    ry = np.argsort(np.argsort(y)).astype(float)
    return float(np.corrcoef(rx, ry)[0, 1]) if len(x) > 2 else float("nan")


def main():
    scr_path = os.path.join(F.CACHE, "screen.json")
    scr_sha = sha256(scr_path)
    marker = os.path.join(F.CACHE, "HOLDOUT_TOUCHED")
    replay = 0
    if os.path.exists(marker):
        with open(marker) as f:
            info = json.load(f)
        if info["screen_sha256"] != scr_sha:
            sys.exit("REFUSED: the holdout was already evaluated for a different selection (screen.json changed). "
                     "A second look with a new selection would contaminate the holdout.")
        replay = info.get("replays", 0) + 1
        info["replays"] = replay
        info["last_replay_utc"] = datetime.now(timezone.utc).isoformat()
    else:
        info = {"first_touch_utc": datetime.now(timezone.utc).isoformat(), "screen_sha256": scr_sha, "replays": 0}
    with open(marker, "w") as f:
        json.dump(info, f, indent=1)

    with open(scr_path) as f:
        scr = json.load(f)
    if scr["prereg_sha256"] != sha256(os.path.join(HERE, "PREREG.md")):
        print("NOTE: PREREG.md changed since screening (see its Amendments section).")
    cfgs = F.grammar()
    groups = scr["holdout_groups"]
    want = sorted(set(groups["H1_survivors"]) | set(groups["H2_random500"]) | set(groups["H3_g1to5"]) |
                  set(groups["H4_best_nonsurvivors"]))
    rows = scr["rows"]
    res = {}
    bench = {}
    for sym in F.SYMBOLS:
        mine = [ci for ci in want if cfgs[ci][0] == sym]
        d = F.load(sym, F.HOLD_END)
        om = d["open_ms"]
        assert om[-1] + F.HOUR_MS == F.HOLD_END
        ind = F.indicators(d)
        rmf = ind["rmf"]
        i_is, i_val, i_ho, i_end = (F.idx_of(om, F.IS_START), F.idx_of(om, F.VAL_START),
                                    F.idx_of(om, F.HOLD_START), len(om))
        u_daily = ind["r"][i_is:i_end].reshape(-1, 24).sum(axis=1)
        ones = np.ones(len(om), np.int8)
        bench[sym] = {}
        for nm, a, b in (("is", i_is, i_val), ("val", i_val, i_ho), ("holdout", i_ho, i_end)):
            m, _ = window_metrics(ones, rmf, a, b)
            m.pop("trades"); m.pop("profit_factor")
            bench[sym][nm] = m
        for ci in mine:
            cfg = cfgs[ci]
            pos = F.build_position(ind, cfg)
            key = F.path_key(sym, pos[i_is:i_ho])
            if key != rows[str(ci)]["path_key"]:
                raise AssertionError(f"pre-holdout path changed for {F.cfg_id(cfg)}: screening and holdout builds disagree")
            r = {"id": F.cfg_id(cfg), "rule": F.describe(cfg)}
            for nm, a, b in (("is", i_is, i_val), ("val", i_val, i_ho), ("holdout", i_ho, i_end)):
                r[nm], _ = window_metrics(pos, rmf, a, b)
            r["holdout_2x"], _ = window_metrics(pos, rmf, i_ho, i_end, 2 * F.COST_SIDE)
            delayed = np.concatenate(([0], pos[:-1])).astype(np.int8)
            r["holdout_delay1"], _ = window_metrics(delayed, rmf, i_ho, i_end)
            _, s_all = window_metrics(pos, rmf, i_is, i_end)
            n_pre = (i_ho - i_is) // 24
            r["alpha_isval"] = alpha_beta(s_all[:n_pre], u_daily[:n_pre])
            r["alpha_holdout"] = alpha_beta(s_all[n_pre:], u_daily[n_pre:])
            res[str(ci)] = r
        print(f"{sym}: evaluated {len(mine)}", flush=True)

    def summarize(ids):
        if not ids:
            return None
        hs = np.array([res[str(i)]["holdout"]["sharpe"] for i in ids])
        hr = np.array([res[str(i)]["holdout"]["ann_return_additive"] for i in ids])
        vs = np.array([res[str(i)]["val"]["sharpe"] for i in ids])
        h2 = np.array([res[str(i)]["holdout_2x"]["ann_return_additive"] for i in ids])
        return {"n": len(ids), "holdout_sharpe_median": float(np.median(hs)), "holdout_sharpe_mean": float(hs.mean()),
                "holdout_sharpe_q10_q90": [float(np.quantile(hs, 0.1)), float(np.quantile(hs, 0.9))],
                "share_holdout_return_positive": float((hr > 0).mean()),
                "share_holdout_sharpe_gt_0_5": float((hs > 0.5).mean()),
                "holdout_ann_return_mean": float(hr.mean()), "holdout_ann_return_median": float(np.median(hr)),
                "holdout_ann_return_2x_median": float(np.median(h2)),
                "spearman_val_vs_holdout_sharpe": spearman(vs, hs)}

    out = {"evaluated_utc": datetime.now(timezone.utc).isoformat(), "replay_number": replay, "screen_sha256": scr_sha,
           "holdout_window": ["2025-07-01", "2026-11-30"], "days": int((F.HOLD_END - F.HOLD_START) // F.DAY_MS),
           "benchmarks_buyhold_1x_incl_funding": bench,
           "group_summaries": {g: summarize(groups[g]) for g in ("H1_survivors", "H2_random500", "H3_g1to5", "H4_best_nonsurvivors")},
           "strategies": res}
    # pre-registered paper-trading decision rule
    dec = []
    for ci in groups["H1_survivors"]:
        r = res[str(ci)]
        ok = (r["holdout"]["sharpe"] >= 0.5 and r["holdout_2x"]["total_return"] > 0 and r["holdout"]["trades"] >= 20)
        dec.append({"id": r["id"], "paper_trade": bool(ok)})
    out["decision"] = {"survivors": dec, "worth_paper_trading": any(x["paper_trade"] for x in dec)}
    with open(os.path.join(F.CACHE, "holdout.json"), "w") as f:
        json.dump(out, f, indent=1)
    print(json.dumps(out["group_summaries"], indent=1))
    print("decision:", out["decision"])


if __name__ == "__main__":
    main()
