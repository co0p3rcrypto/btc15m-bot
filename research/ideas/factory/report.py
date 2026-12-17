#!/usr/bin/env python3
"""Build results.json and RESULTS.md from data/cache/screen.json, holdout.json and
screen_table.npz. Also computes one post-hoc (not pre-registered) leniency check:
the DSR with the pure-noise variance V = 1/T and N_eff instead of the observed V and N.
Run: python3 -I -B report.py"""
import os
import sys
import json
import math

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np  # noqa: E402
import fflib as F  # noqa: E402


def pct(x):
    return "n/a" if x is None else f"{x * 100:+.1f}%"


def main():
    scr = json.load(open(os.path.join(F.CACHE, "screen.json")))
    ho = json.load(open(os.path.join(F.CACHE, "holdout.json")))
    man = json.load(open(os.path.join(F.DATA, "manifest.json")))
    tab = np.load(os.path.join(F.CACHE, "screen_table.npz"))
    T = scr["days"]["isval"]
    N = scr["N"]
    re = scr["families"]["real"]

    # post-hoc leniency check (labelled as such)
    lenient = {}
    for fam in ("real", "null"):
        neff = scr["families"][fam]["sens_neff"]["n_eff_li_ji"]
        sr0 = F.expected_max_sr(neff, 1.0 / T)
        d = F.deflated_sr(tab[f"{fam}_sr_d"], tab[f"{fam}_skew"], tab[f"{fam}_kurt"], T, sr0)
        g15 = tab[f"{fam}_g1"] & tab[f"{fam}_g2"] & tab[f"{fam}_g3"] & tab[f"{fam}_g4"] & tab[f"{fam}_g5"]
        lenient[fam] = {"sr0_annualised": sr0 * math.sqrt(365), "max_dsr": float(np.max(d)),
                        "n_dsr_ge_095_all": int((d >= 0.95).sum()), "n_g1to5_and_dsr_ge_095": int((g15 & (d >= 0.95)).sum())}
    best_sr = float(tab["real_sr_d"].max())
    # number of trials at which the best IS+VAL Sharpe would just reach DSR 0.95 (V = 1/T, normal returns)
    n_break = 1
    while n_break < 10 ** 7:
        if (best_sr - F.expected_max_sr(n_break + 1, 1.0 / T)) * math.sqrt(T - 1) < 1.6449:
            break
        n_break += 1

    strat = ho["strategies"]
    groups = scr["holdout_groups"]
    h4 = [dict(strat[str(ci)], cfg_index=ci, screen=scr["rows"][str(ci)]) for ci in groups["H4_best_nonsurvivors"]]
    best = h4[0] if h4 else None

    def econ(ann):
        return {f"${a}_{lv}x": round(a * lv * ann / 52, 2) for a in (25, 50, 100) for lv in (1, 2)}

    results = {
        "prereg_sha256_at_screening": scr["prereg_sha256"],
        "data": {"source": man["source"], "symbols": list(man["symbols"].keys()), "months": man["months"],
                 "bars_per_symbol": 54048, "bars_filled_from_rest": {k: v["bars_filled_from_rest"] for k, v in man["symbols"].items()},
                 "funding": "Binance 8h funding, accrued hourly; charged/credited on held positions"},
        "costs": {"per_side": F.COST_SIDE, "round_trip": 2 * F.COST_SIDE, "stress": "2x"},
        "N": {"configs": scr["n_configs"], "flat_dropped": scr["n_flat"], "duplicate_paths_dropped": scr["n_duplicate_paths"],
              "distinct_strategies_N": N, "n_eff_li_ji_real": re["sens_neff"]["n_eff_li_ji"]},
        "funnel": {"real": re["funnel"], "null": scr["families"]["null"]["funnel"]},
        "gate_alone": {"real": re["alone"], "null": scr["families"]["null"]["alone"]},
        "funnel_by_family_real": re["by_family"],
        "dsr_inputs": {fam: {k: scr["families"][fam][k] for k in ("var_sr_daily", "sr0_daily", "sr0_annualised", "max_dsr", "isval_sr_ann_max")}
                       for fam in ("real", "null")},
        "bh": {fam: {"q": 0.10, "p_cutoff": scr["families"][fam]["bh_p_cutoff"], "min_val_p": scr["families"][fam]["min_val_p"],
                     "needed_p_for_rank1": 0.10 / N} for fam in ("real", "null")},
        "sensitivity": {"neff": {fam: scr["families"][fam]["sens_neff"] for fam in ("real", "null")},
                        "bh_within_g1to4": {fam: scr["families"][fam]["sens_bh_within_g1to4"] for fam in ("real", "null")},
                        "posthoc_lenient_dsr_V_1overT_Neff": lenient,
                        "posthoc_trials_at_which_best_isval_sharpe_reaches_dsr_095": n_break},
        "survivors": [],
        "holdout": {"window": ho["holdout_window"], "days": ho["days"], "group_summaries": ho["group_summaries"],
                    "buyhold": {s: ho["benchmarks_buyhold_1x_incl_funding"][s]["holdout"] for s in F.SYMBOLS},
                    "best_nonsurvivors_H4": [{"id": x["id"], "rule": x["rule"], "is": x["is"], "val": x["val"], "holdout": x["holdout"],
                                              "holdout_2x": x["holdout_2x"], "holdout_delay1_sharpe": x["holdout_delay1"]["sharpe"],
                                              "alpha_isval": x["alpha_isval"], "alpha_holdout": x["alpha_holdout"],
                                              "dsr": x["screen"]["dsr"], "mc_p95": x["screen"]["mc_p95"]} for x in h4]},
        "decision": ho["decision"],
        "small_account_weekly_usd_if_best_nonsurvivor_were_traded": econ(best["holdout"]["ann_return_additive"]) if best else None,
    }
    json.dump(results, open(os.path.join(HERE, "results.json"), "w"), indent=1)

    nl = scr["families"]["null"]
    L = []
    L.append("# Strategy factory, honest version: results\n")
    L.append("Pre-registration: `PREREG.md` (written 2026-12-17 02:19 UTC, before any return was computed; two data/implementation amendments logged there). "
             "Numbers: `results.json`. Reproduce: `bash run_all.sh`.\n")
    L.append("## Verdict\n")
    L.append(f"**Nothing survives.** Out of N = {N:,} distinct hourly strategies on 8 Hyperliquid-listed majors, "
             f"{re['funnel']['g5']} passed every in-sample and validation gate (G1–G5). **Zero** passed the deflated Sharpe ratio (G6) or Benjamini–Hochberg (G7), "
             "and that holds even when each gate is applied on its own to all N strategies. The random-timing null also ends at zero, "
             f"from {nl['funnel']['g5']} G1–G5 passers.\n")
    L.append(f"* **Validation looks good, but it does not carry over.** The 77 G1–G5 passers had a median holdout Sharpe of "
             f"{ho['group_summaries']['H3_g1to5']['holdout_sharpe_median']:+.2f}, and only {ho['group_summaries']['H3_g1to5']['share_holdout_return_positive'] * 100:.0f}% made money.\n"
             f"* **The best-looking candidates did worst.** The ten best non-survivors (highest DSR among G1–G5) **all lost money** on the holdout "
             f"(median Sharpe {ho['group_summaries']['H4_best_nonsurvivors']['holdout_sharpe_median']:+.2f}).\n"
             f"* **A random pick does about as well as the gates.** A random sample of 500 factory strategies had a median holdout Sharpe of "
             f"{ho['group_summaries']['H2_random500']['holdout_sharpe_median']:+.2f}; most of these are cost-destroyed high-turnover rules.\n"
             f"* **Among the passers, validation ranks the wrong way.** Within the G1–G5 passers, validation Sharpe and holdout Sharpe are "
             f"rank-correlated at {ho['group_summaries']['H3_g1to5']['spearman_val_vs_holdout_sharpe']:+.2f}.\n")
    L.append("* **Bear-market context:** the holdout was a bear market, with every coin's buy-and-hold negative (Sharpe -0.04 to -0.88). "
             "The long-only passers lost less than buy-and-hold only because they held positions 10–20% of the time. That is less exposure, not an edge: "
             "they are long beta with a volatility filter, and they lost money in absolute terms.\n")
    L.append("**Not worth paper-trading on Hyperliquid.** The pre-registered decision rule needs at least one G1–G7 survivor, and there is none. "
             "A $25–$100 account would expect about **$0 per week before costs and a small loss after them**; see the small-account section.\n")
    L.append("Why AlgoFactory-style results appear anyway:\n")
    L.append(f"* The best of {N:,} strategies reached an IS+VAL Sharpe of {re['isval_sr_ann_max']:.2f}, and the best random-timing clone reached {nl['isval_sr_ann_max']:.2f}.\n"
             f"* Given how widely the trial Sharpes are spread, the expected *maximum* Sharpe from luck alone is SR0 = {re['sr0_annualised']:.2f}.\n"
             f"* Profit factors of 2–4 over 100–300 trades are common among the passers (see table below), so a factory can always show you one.\n")

    L.append("## Data\n")
    L.append(f"* **Prices:** Binance USDT-M perp 1h klines, {man['months'][0]} to {man['months'][1]} (the first 3 months are warm-up only). "
             "Every monthly file was verified against Binance's SHA-256 checksum.\n"
             "* **Symbols:** BTC, ETH, SOL, XRP, LTC, DOGE, BNB, ADA, the top Hyperliquid perps by volume that have history back to 2020. Choosing them is survivorship-biased, which favours long strategies.\n"
             "* **Gaps:** 120 bars each for SOL, XRP and LTC were absent from the bulk dump and were filled from Binance futures REST. No bars are synthetic.\n"
             "* **Funding:** Binance funding history, accrued hourly (Hyperliquid pays hourly). Longs paid about 9–19%/yr of notional in most coins during IS, and SOL shorts paid about 1%/hour at the FTX crash.\n"
             "* **Costs:** 0.065% per side (0.045% taker + 0.02% slippage), so 0.13% per round trip; a 2x stress test is a gate.\n"
             "* **Splits:**\n"
             "  * IS: 2021-01-01 to 2023-12-31\n"
             "  * VAL: 2024-01-01 to 2025-06-30\n"
             "  * Holdout: 2025-07-01 to 2026-11-30 (518 days), read once\n")

    L.append("## Strategy count\n")
    L.append(f"* **Configs:** {scr['n_configs']:,} configurations in 8 families:\n"
             "  * MA cross, Donchian breakout, time-series momentum\n"
             "  * z-score/Bollinger, RSI\n"
             "  * volume shock, taker-flow imbalance\n"
             "  * calendar\n"
             "* **Variants:** each has L/S/LS directions, a rule exit or 1/4/12/24/72h holds, and none/high-vol/low-vol filters.\n"
             f"* **Dropped:** {scr['n_flat']} never traded and {scr['n_duplicate_paths']:,} duplicated another strategy's position path.\n"
             f"* **N = {N:,}** distinct strategies, the trial count used for deflation.\n"
             f"* **Effective independent trials:** {re['sens_neff']['n_eff_li_ji']:,.0f} (Li–Ji eigenvalue estimate).\n")

    L.append("## Gate funnel (cumulative; real vs random-timing null)\n")
    L.append("| gate | rule | real | null | real, gate alone | null, gate alone |\n|---|---|---|---|---|---|")
    desc = {"g1": "IS Sharpe > 1 and ≥ 100 IS trades", "g2": "≥ 3 of 4 IS 9-month blocks positive", "g3": "IS Sharpe at 2x costs > 0.5",
            "g4": "MC reshuffle p95 max DD ≤ 50% and ≤ 2× IS annual return", "g5": "VAL Sharpe > 0.5, ≥ 30 VAL trades (no re-fit)",
            "g6": "Deflated Sharpe ≥ 0.95 (IS+VAL, N trials)", "g7": "BH FDR q = 0.10 on VAL p-values, all N"}
    L.append(f"| start | all distinct strategies | {N:,} | {N:,} | | |")
    for g in ["g1", "g2", "g3", "g4", "g5", "g6", "g7"]:
        L.append(f"| {g.upper()} | {desc[g]} | {re['funnel'][g]:,} | {nl['funnel'][g]:,} | {re['alone'].get(g, '–')} | {nl['alone'].get(g, '–')} |")
    L.append("")
    L.append("**How to read the funnel:**\n")
    L.append(f"* **G1–G5:** the real factory passes about {re['funnel']['g5'] / max(nl['funnel']['g5'], 1):.0f}× more strategies than the null, so there is *some* structure in-sample.\n"
             "  * Almost all of it is long-only momentum with a high-vol filter on SOL and ADA, the coins with the biggest 2021 run.\n"
             "  * It did not survive the holdout.\n"
             "* **G6, DSR:**\n"
             f"  * V[SR] (daily) = {re['var_sr_daily']:.2e}, so SR0 = {re['sr0_annualised']:.2f} annualised.\n"
             f"  * Best observed IS+VAL Sharpe = {re['isval_sr_ann_max']:.2f}; max DSR = {re['max_dsr']:.4f}.\n"
             "* **G7, BH:**\n"
             f"  * The smallest VAL p-value is {re['min_val_p']:.5f}.\n"
             f"  * The first BH rejection would need p ≤ {0.10 / N:.1e}, so no rejections.\n")

    L.append("### Funnel by family (real)\n")
    L.append("| family | n | G1 | G2 | G3 | G4 | G5 | G6 | G7 |\n|---|---|---|---|---|---|---|---|---|")
    for k, v in re["by_family"].items():
        L.append(f"| {k} | {v['n']:,} | {v['g1']} | {v['g2']} | {v['g3']} | {v['g4']} | {v['g5']} | {v['g6']} | {v['g7']} |")
    L.append("")

    L.append("## Survivors\n")
    L.append("**None.** H1 is empty, so the pre-registered fallback group H4 was evaluated instead: the 10 G1–G5 passers with the highest DSR. These are **not survivors**. "
             "Each had DSR ≈ 0, and they are shown only to show what the best-looking factory output does out of sample.\n")
    L.append("| rule | IS Sharpe / CAGR / maxDD / trades / PF | VAL Sharpe / CAGR / maxDD / trades / PF | **Holdout** Sharpe / CAGR / maxDD / trades / PF | holdout 2x-cost ret |\n|---|---|---|---|---|")
    for x in h4:
        def f(m):
            return f"{m['sharpe']:+.2f} / {pct(m['cagr'])} / {m['max_drawdown'] * 100:.0f}% / {m['trades']} / {m['profit_factor']:.2f}"
        L.append(f"| {x['rule'].replace('|z|', 'abs(z)')} | {f(x['is'])} | {f(x['val'])} | **{f(x['holdout'])}** | {pct(x['holdout_2x']['total_return'])} |")
    L.append("")
    L.append("Holdout buy-and-hold at 1x including funding, for context:\n")
    L.append("| symbol | Sharpe | CAGR | max DD |\n|---|---|---|---|")
    for s in F.SYMBOLS:
        b = ho["benchmarks_buyhold_1x_incl_funding"][s]["holdout"]
        L.append(f"| {s.replace('USDT', '')} | {b['sharpe']:+.2f} | {pct(b['cagr'])} | {b['max_drawdown'] * 100:.0f}% |")
    L.append("")

    L.append("## Holdout comparison groups (evaluated once)\n")
    L.append("| group | n | median Sharpe | share with return > 0 | share with Sharpe > 0.5 | median ann. return (1x costs) | median ann. return (2x costs) | Spearman(VAL Sharpe, holdout Sharpe) |\n|---|---|---|---|---|---|---|---|")
    names = {"H2_random500": "H2 random 500 of N", "H3_g1to5": "H3 all G1–G5 passers", "H4_best_nonsurvivors": "H4 best 10 non-survivors"}
    for g, nm in names.items():
        s = ho["group_summaries"][g]
        L.append(f"| {nm} | {s['n']} | {s['holdout_sharpe_median']:+.2f} | {s['share_holdout_return_positive'] * 100:.0f}% | "
                 f"{s['share_holdout_sharpe_gt_0_5'] * 100:.0f}% | {pct(s['holdout_ann_return_median'])} | {pct(s['holdout_ann_return_2x_median'])} | {s['spearman_val_vs_holdout_sharpe']:+.2f} |")
    L.append("")

    L.append("## Sensitivity checks\n")
    sn = re["sens_neff"]
    L.append(f"* **Effective-N (pre-registered):** with N_eff = {sn['n_eff_li_ji']:,.0f} in place of N, SR0 = {sn['sr0_annualised_with_neff']:.2f}. G1–G5 ∧ DSR(N_eff) ≥ 0.95 passes **{sn['g1to5_and_dsr_neff']}**.\n"
             f"* **BH within G1–G4 passers only (pre-registered):** {re['sens_bh_within_g1to4']['rejected']} rejections.\n"
             "* **Post-hoc, most lenient DSR (not pre-registered):**\n"
             "  * Setup: V = 1/T (pure estimation noise, which ignores the extra spread from cost-destroyed strategies) and N_eff trials.\n"
             f"  * Real: SR0 = {lenient['real']['sr0_annualised']:.2f}, max DSR = {lenient['real']['max_dsr']:.3f}, and G1–G5 passers with DSR ≥ 0.95 = **{lenient['real']['n_g1to5_and_dsr_ge_095']}**.\n"
             f"  * Null: {lenient['null']['n_g1to5_and_dsr_ge_095']}.\n"
             f"  * Break-even: under these lenient assumptions, the single best IS+VAL Sharpe would reach DSR 0.95 only if no more than about **{n_break} strategies** had been tried.\n"
             "* **Execution:** the H4 table also has a 1-bar-delay holdout Sharpe and holdout alpha vs buy-and-hold in `results.json`.\n")

    L.append("## Small-account economics ($25–$100, 1–2x)\n")
    if best:
        ann = best["holdout"]["ann_return_additive"]
        L.append(f"There is no survivor, so the honest expectation is about **$0/week before costs and slightly negative after**. "
                 f"For illustration only, the top non-survivor ({best['rule']}) returned {pct(ann)}/yr on the holdout:\n")
        e = econ(ann)
        L.append("| account | 1x | 2x |\n|---|---|---|")
        for a in (25, 50, 100):
            L.append(f"| ${a} | ${e[f'${a}_1x']:+.2f}/wk | ${e[f'${a}_2x']:+.2f}/wk |")
        L.append("\nEven a genuine Sharpe-1 edge with about 30%/yr return would make about $0.15–$1.15 per week on $25–$100 at 1–2x. "
                 "That is a small amount, but Hyperliquid's $10 minimum notional is not a constraint at these sizes.\n")

    L.append("## Caveats\n")
    L.append("* **Venue:** Binance prices and funding stand in for Hyperliquid's. Neither has intrabar stops, partial fills or liquidation modelling at 1x.\n"
             "* **Symbol choice:** today's majors were chosen with hindsight, which flatters long strategies. A clean result would only get worse without that bias.\n"
             "* **Scope:** the grammar is broad but finite. A different grammar is a new set of trials and needs its own N.\n")
    open(os.path.join(HERE, "RESULTS.md"), "w").write("\n".join(L) + "\n")
    print("wrote results.json and RESULTS.md; lenient", lenient, "n_break", n_break)


if __name__ == "__main__":
    main()
