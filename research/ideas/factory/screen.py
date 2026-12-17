#!/usr/bin/env python3
"""Screening run over in-sample + validation ONLY (data hard-cut at 2025-07-01 00:00 UTC).

Builds every configuration in the grammar, drops flat and duplicate position paths,
builds one random-timing null clone per distinct strategy, applies gates G1-G7 from
PREREG.md to both families, and fixes the holdout groups H1-H4.

Run:  python3 -I -B screen.py
Out:  data/cache/screen.json, data/cache/screen_table.npz
"""
import os
import sys
import json
import time
import math
import hashlib

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np  # noqa: E402
import fflib as F  # noqa: E402

Q_FDR = 0.10
DSR_MIN = 0.95


def sha256(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def family_stats(dg, dt, d_is, blocks):
    """Vectorised per-strategy statistics from daily gross P&L and daily turnover."""
    n = dg.shape[0]
    out = {k: np.zeros(n) for k in ["is_sr", "is_sr2", "val_sr", "isval_sr_ann", "sr_d", "skew", "kurt",
                                     "p_val", "t_val", "is_ann", "val_ann", "isval_ann", "blocks_pos"]}
    c = F.COST_SIDE
    for lo in range(0, n, 2000):
        g = dg[lo:lo + 2000].astype(np.float64)
        t = dt[lo:lo + 2000].astype(np.float64)
        net1 = g - c * t
        net2 = g - 2 * c * t
        out["is_sr"][lo:lo + 2000] = F.ann_sharpe(net1[:, :d_is])
        out["is_sr2"][lo:lo + 2000] = F.ann_sharpe(net2[:, :d_is])
        out["val_sr"][lo:lo + 2000] = F.ann_sharpe(net1[:, d_is:])
        out["isval_sr_ann"][lo:lo + 2000] = F.ann_sharpe(net1)
        sr, sk, ku = F.moments(net1)
        out["sr_d"][lo:lo + 2000] = sr
        out["skew"][lo:lo + 2000] = sk
        out["kurt"][lo:lo + 2000] = ku
        p, tv = F.onesided_p(net1[:, d_is:])
        out["p_val"][lo:lo + 2000] = p
        out["t_val"][lo:lo + 2000] = tv
        out["is_ann"][lo:lo + 2000] = net1[:, :d_is].mean(axis=1) * 365
        out["val_ann"][lo:lo + 2000] = net1[:, d_is:].mean(axis=1) * 365
        out["isval_ann"][lo:lo + 2000] = net1.mean(axis=1) * 365
        bp = np.zeros(net1.shape[0])
        for a, b in zip(blocks[:-1], blocks[1:]):
            bp += (net1[:, a:b].sum(axis=1) > 0)
        out["blocks_pos"][lo:lo + 2000] = bp
    out["p_val"] = np.where(np.isfinite(out["p_val"]), out["p_val"], 1.0)
    return out


def main():
    t0 = time.time()
    prereg_sha = sha256(os.path.join(HERE, "PREREG.md"))
    cfgs = F.grammar()
    n_cfg = len(cfgs)
    D = (F.HOLD_START - F.IS_START) // F.DAY_MS
    d_is = (F.VAL_START - F.IS_START) // F.DAY_MS
    blocks = [(b - F.IS_START) // F.DAY_MS for b in F.IS_BLOCKS]
    print(f"configs {n_cfg}, days {D} (IS {d_is}, VAL {D - d_is}), blocks {blocks}", flush=True)

    status = np.zeros(n_cfg, np.int8)  # 0 kept, 1 flat, 2 duplicate path
    real_dg = np.zeros((n_cfg, D), np.float32)
    real_dt = np.zeros((n_cfg, D), np.uint8)
    null_dg = np.zeros((n_cfg, D), np.float32)
    null_dt = np.zeros((n_cfg, D), np.uint8)
    trades = np.zeros((n_cfg, 4), np.int32)  # real IS, real VAL, null IS, null VAL
    expo = np.zeros(n_cfg, np.float32)
    keys = [None] * n_cfg
    seen = {}
    sym_meta = {}
    by_sym = {s: [i for i, c in enumerate(cfgs) if c[0] == s] for s in F.SYMBOLS}

    for sym in F.SYMBOLS:
        d = F.load(sym, F.HOLD_START)
        om = d["open_ms"]
        assert om[-1] + F.HOUR_MS == F.HOLD_START, "screen data must end exactly at the holdout start"
        assert not np.any(om >= F.HOLD_START)
        ind = F.indicators(d)
        i_is, i_val, i_end = F.idx_of(om, F.IS_START), F.idx_of(om, F.VAL_START), len(om)
        cuts = [i_is, i_val, i_end]
        rmf = ind["rmf"]
        bh_dg, _ = F.daily_window(np.ones(len(om), np.int8), rmf, i_is, i_end)
        sym_meta[sym] = {"bars": int(i_end - i_is), "missing_bars_in_window": int(d["missing"][i_is:i_end].sum()),
                         "buyhold_is_sr": float(F.ann_sharpe(bh_dg[:d_is])),
                         "buyhold_val_sr": float(F.ann_sharpe(bh_dg[d_is:])),
                         "buyhold_is_ann": float(bh_dg[:d_is].mean() * 365),
                         "buyhold_val_ann": float(bh_dg[d_is:].mean() * 365),
                         "funding_is_ann_pct": float(d["funding"][i_is:i_val].sum() / 3 * 100),
                         "funding_val_ann_pct": float(d["funding"][i_val:i_end].sum() / 1.5 * 100)}
        for ci in by_sym[sym]:
            cfg = cfgs[ci]
            pos = F.build_position(ind, cfg)
            seg = pos[i_is:i_end]
            if not seg.any():
                status[ci] = 1
                continue
            key = F.path_key(sym, seg)
            if key in seen:
                status[ci] = 2
                continue
            seen[key] = ci
            keys[ci] = key
            real_dg[ci], real_dt[ci] = F.daily_window(pos, rmf, i_is, i_end)
            trades[ci, 0] = F.n_trades(pos, i_is, i_val)
            trades[ci, 1] = F.n_trades(pos, i_val, i_end)
            expo[ci] = np.count_nonzero(seg) / len(seg)
            npos = F.null_position(pos, ci, cfg[3], cuts)
            null_dg[ci], null_dt[ci] = F.daily_window(npos, rmf, i_is, i_end)
            trades[ci, 2] = F.n_trades(npos, i_is, i_val)
            trades[ci, 3] = F.n_trades(npos, i_val, i_end)
        print(f"  {sym}: done ({time.time() - t0:.0f}s), kept so far {int((status == 0).sum())}", flush=True)
        del ind

    K = np.flatnonzero(status == 0)
    N = len(K)
    print(f"distinct non-flat strategies N = {N} (flat {int((status == 1).sum())}, duplicate paths {int((status == 2).sum())})", flush=True)

    fams = {}
    for name, dg, dt, tcol in (("real", real_dg, real_dt, (0, 1)), ("null", null_dg, null_dt, (2, 3))):
        st = family_stats(dg[K], dt[K], d_is, blocks)
        st["tr_is"] = trades[K, tcol[0]].astype(np.float64)
        st["tr_val"] = trades[K, tcol[1]].astype(np.float64)
        var_sr = float(np.var(st["sr_d"], ddof=1))
        sr0 = F.expected_max_sr(N, var_sr)
        st["dsr"] = F.deflated_sr(st["sr_d"], st["skew"], st["kurt"], D, sr0)
        rej, cut = F.bh_reject(st["p_val"], Q_FDR)
        st["bh"] = rej
        fams[name] = {"st": st, "var_sr": var_sr, "sr0": sr0, "bh_cut": cut, "dg": dg, "dt": dt}
        print(f"  {name}: V[SR_daily]={var_sr:.3e} SR0_daily={sr0:.4f} (ann {sr0 * math.sqrt(365):.2f}); BH cut={cut}", flush=True)

    # G1-G3 (cheap), then Monte Carlo G4 on the G1-G3 passers only
    for name in ("real", "null"):
        st = fams[name]["st"]
        g1 = (st["is_sr"] > 1.0) & (st["tr_is"] >= 100)
        g2 = st["blocks_pos"] >= 3
        g3 = st["is_sr2"] > 0.5
        st["g1"], st["g2"], st["g3"] = g1, g2, g3
        st["mc_p95"] = np.full(N, np.nan)
        st["is_pf"] = np.full(N, np.nan)
        st["g4"] = np.zeros(N, bool)
    for sym in F.SYMBOLS:
        need = {name: [j for j in np.flatnonzero(fams[name]["st"]["g1"] & fams[name]["st"]["g2"] & fams[name]["st"]["g3"])
                       if cfgs[K[j]][0] == sym] for name in ("real", "null")}
        if not need["real"] and not need["null"]:
            continue
        d = F.load(sym, F.HOLD_START)
        ind = F.indicators(d)
        om = d["open_ms"]
        i_is, i_val, i_end = F.idx_of(om, F.IS_START), F.idx_of(om, F.VAL_START), len(om)
        for name in ("real", "null"):
            st = fams[name]["st"]
            for j in need[name]:
                ci = int(K[j])
                pos = F.build_position(ind, cfgs[ci])
                if name == "null":
                    pos = F.null_position(pos, ci, cfgs[ci][3], [i_is, i_val, i_end])
                tp = F.trade_pnls(pos, ind["rmf"], i_is, i_val)
                p95 = F.mc_maxdd_p95(tp, np.random.default_rng([F.SEED, 7, ci]))
                st["mc_p95"][j] = p95
                st["is_pf"][j] = F.profit_factor(tp)
                st["g4"][j] = (p95 <= 0.50) and (p95 <= 2.0 * st["is_ann"][j])
        print(f"  MC {sym}: real {len(need['real'])}, null {len(need['null'])} ({time.time() - t0:.0f}s)", flush=True)
        del ind

    out = {"prereg_sha256": prereg_sha, "n_configs": n_cfg, "N": N,
           "n_flat": int((status == 1).sum()), "n_duplicate_paths": int((status == 2).sum()),
           "days": {"is": int(d_is), "val": int(D - d_is), "isval": int(D)},
           "symbols": sym_meta, "families": {}}
    gate_names = ["g1", "g2", "g3", "g4", "g5", "g6", "g7"]
    fam_of = np.array([cfgs[k][1] for k in K])
    fam_of = np.where(np.char.startswith(fam_of.astype(str), "cal_"), "calendar", fam_of)
    for name in ("real", "null"):
        f = fams[name]
        st = f["st"]
        st["g5"] = (st["val_sr"] > 0.5) & (st["tr_val"] >= 30)
        st["g6"] = st["dsr"] >= DSR_MIN
        st["g7"] = st["bh"]
        cum = np.ones(N, bool)
        funnel, alone = {}, {}
        for g in gate_names:
            cum = cum & st[g]
            funnel[g] = int(cum.sum())
            if g != "g4":
                alone[g] = int(st[g].sum())
        st["survivor"] = cum
        by_fam = {}
        for fam in sorted(set(fam_of.tolist())):
            m = fam_of == fam
            c2 = np.ones(N, bool)
            row = {"n": int(m.sum())}
            for g in gate_names:
                c2 = c2 & st[g]
                row[g] = int((c2 & m).sum())
            by_fam[fam] = row
        # sensitivity: BH only among G1-G4 passers
        g14 = st["g1"] & st["g2"] & st["g3"] & st["g4"]
        sub = np.flatnonzero(g14)
        bh_sub = np.zeros(N, bool)
        if len(sub):
            r, _ = F.bh_reject(st["p_val"][sub], Q_FDR)
            bh_sub[sub] = r
        g15 = g14 & st["g5"]
        f["summary"] = {
            "var_sr_daily": f["var_sr"], "sr0_daily": f["sr0"], "sr0_annualised": f["sr0"] * math.sqrt(365),
            "bh_p_cutoff": f["bh_cut"], "funnel": funnel, "alone": alone, "by_family": by_fam,
            "sens_bh_within_g1to4": {"rejected": int(bh_sub.sum()), "survivors_if_used_for_g7": int((g15 & st["g6"] & bh_sub).sum())},
            "isval_sr_ann_quantiles": {q: float(np.quantile(st["isval_sr_ann"], q)) for q in (0.01, 0.05, 0.25, 0.5, 0.75, 0.95, 0.99)},
            "isval_sr_ann_max": float(st["isval_sr_ann"].max()),
            "is_sr_ann_max": float(st["is_sr"].max()),
            "val_sr_ann_max": float(st["val_sr"].max()),
            "max_dsr": float(np.nanmax(st["dsr"])),
            "min_val_p": float(st["p_val"].min()),
        }
        out["families"][name] = f["summary"]
        print(name, "funnel", funnel, "alone", alone, flush=True)

    # sensitivity: effective number of independent trials (Li & Ji) from IS+VAL daily correlations
    for name in ("real", "null"):
        f = fams[name]
        st = f["st"]
        net = (f["dg"][K].astype(np.float64) - F.COST_SIDE * f["dt"][K].astype(np.float64))
        sd = net.std(axis=1)
        ok = sd > 0
        Z = ((net[ok] - net[ok].mean(axis=1, keepdims=True)) / sd[ok, None]).astype(np.float64)
        G = (Z.T @ Z) / Z.shape[1]
        eig = np.linalg.eigvalsh(G)
        meff = F.li_ji_meff(eig)
        sr0e = F.expected_max_sr(meff, f["var_sr"])
        dsr_e = F.deflated_sr(st["sr_d"], st["skew"], st["kurt"], D, sr0e)
        g15 = st["g1"] & st["g2"] & st["g3"] & st["g4"] & st["g5"]
        st["dsr_eff"] = dsr_e
        out["families"][name]["sens_neff"] = {
            "n_eff_li_ji": meff, "sr0_annualised_with_neff": sr0e * math.sqrt(365),
            "g1to5_and_dsr_neff": int((g15 & (dsr_e >= DSR_MIN)).sum()),
            "g1to5_and_dsr_neff_and_bh": int((g15 & (dsr_e >= DSR_MIN) & st["g7"]).sum()),
            "top_eigen_share": float(eig[-1] / eig.sum()), "top10_eigen_share": float(eig[-10:].sum() / eig.sum()),
        }
        print(name, "N_eff", out["families"][name]["sens_neff"], flush=True)
        del Z, G, net

    # holdout groups (fixed here, before any holdout data is read)
    st = fams["real"]["st"]
    g15 = st["g1"] & st["g2"] & st["g3"] & st["g4"] & st["g5"]
    rng = np.random.default_rng(F.SEED)
    h1 = [int(K[j]) for j in np.flatnonzero(st["survivor"])]
    h2 = sorted(int(x) for x in rng.choice(K, size=min(500, N), replace=False))
    g15_idx = [int(K[j]) for j in np.flatnonzero(g15)]
    h3 = g15_idx if len(g15_idx) <= 500 else sorted(int(x) for x in np.random.default_rng(F.SEED + 1).choice(g15_idx, 500, replace=False))
    h4 = []
    if not h1 and g15.any():
        jj = np.flatnonzero(g15)
        h4 = [int(K[j]) for j in jj[np.argsort(-st["dsr"][jj], kind="stable")][:10]]
    out["holdout_groups"] = {"H1_survivors": h1, "H2_random500": h2, "H3_g1to5": h3, "H4_best_nonsurvivors": h4,
                             "H3_is_sample": len(g15_idx) > 500, "n_g1to5": len(g15_idx)}

    # row table for the report
    row_of = {int(k): j for j, k in enumerate(K)}
    def row(ci, fam="real"):
        s = fams[fam]["st"]
        j = row_of[ci]
        r = {"cfg_index": ci, "id": F.cfg_id(cfgs[ci]), "rule": F.describe(cfgs[ci]), "path_key": keys[ci]}
        for k in ["is_sr", "is_sr2", "val_sr", "isval_sr_ann", "dsr", "dsr_eff", "p_val", "t_val", "is_ann", "val_ann",
                  "tr_is", "tr_val", "blocks_pos", "mc_p95", "is_pf", "skew", "kurt"]:
            v = float(s[k][j])
            r[k] = v if math.isfinite(v) else None
        r["gates"] = {g: bool(s[g][j]) for g in gate_names}
        r["exposure"] = float(expo[ci])
        return r
    groups_union = sorted(set(h1) | set(h2) | set(h3) | set(h4))
    out["rows"] = {str(ci): row(ci) for ci in groups_union}
    jj = np.argsort(-st["isval_sr_ann"], kind="stable")[:15]
    out["top15_isval_sharpe_real"] = [row(int(K[j])) for j in jj]
    jj = np.flatnonzero(g15)
    out["g1to5_real_ranked_by_dsr"] = [row(int(K[j])) for j in jj[np.argsort(-st["dsr"][jj], kind="stable")][:40]]
    stn = fams["null"]["st"]
    jj = np.flatnonzero(stn["survivor"])
    out["null_survivors"] = [{"cfg_index": int(K[j]), "id": "NULL~" + F.cfg_id(cfgs[K[j]]), "isval_sr_ann": float(stn["isval_sr_ann"][j]),
                              "val_sr": float(stn["val_sr"][j]), "dsr": float(stn["dsr"][j])} for j in jj]
    out["runtime_s"] = time.time() - t0
    os.makedirs(F.CACHE, exist_ok=True)
    with open(os.path.join(F.CACHE, "screen.json"), "w") as fh:
        json.dump(out, fh, indent=1)
    np.savez_compressed(os.path.join(F.CACHE, "screen_table.npz"), K=K,
                        **{f"{name}_{k}": v for name in ("real", "null") for k, v in fams[name]["st"].items()
                           if isinstance(v, np.ndarray)})
    print(f"done in {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()
