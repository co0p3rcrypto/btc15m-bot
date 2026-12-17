"""Nine fixed gates. Change a threshold only with a written reason, never to rescue a strategy."""

GATES = [
    # (name, rule text, metric fn -> value, test fn -> PASS/WARN/FAIL)
    ("Sample size", ">=100 trades (>=200 clean)", lambda m: m["trades"],
     lambda v: "PASS" if v >= 200 else "WARN" if v >= 100 else "FAIL"),
    ("Out-of-sample", "Sharpe > 0 and PF > 1", lambda m: f"SR {m['oos_sharpe']:.2f} / PF {m['oos_pf']:.2f} ({m['oos_trades']} tr)",
     None),
    ("Cost stress", "OOS PF > 1 at 2x costs", lambda m: round(m["pf_2x_cost"], 2), lambda v: "PASS" if v > 1 else "FAIL"),
    ("Walk-forward", ">=60% windows positive, efficiency >=0.5", lambda m: f"{m['wf_pos']:.0%} pos / eff {m['wf_eff']:.2f}", None),
    ("Bootstrap", ">=90% resamples Sharpe > 0", lambda m: round(m["boot_pos"], 3), lambda v: "PASS" if v >= 0.9 else "WARN" if v >= 0.8 else "FAIL"),
    ("Monte Carlo drawdown", "p95 drawdown <= 30%", lambda m: f"{m['mc_dd95']:.1%}", None),
    ("Parameter plateau", ">=50% neighbours OOS Sharpe > 0", lambda m: round(m["plateau"], 2), lambda v: "PASS" if v >= 0.5 else "FAIL"),
    ("Profit source", ">=60% of profit from price, not funding", lambda m: round(m["profit_from_price"], 2), lambda v: "PASS" if v >= 0.6 else "FAIL"),
    ("Deflated Sharpe", ">=0.95 after all configs searched", lambda m: round(m["dsr"], 3), lambda v: "PASS" if v >= 0.95 else "WARN" if v >= 0.8 else "FAIL"),
]


def _special(name, m):
    if name == "Out-of-sample":
        return "PASS" if m["oos_sharpe"] > 0 and m["oos_pf"] > 1 else "FAIL"
    if name == "Walk-forward":
        if m["wf_pos"] >= 0.6 and m["wf_eff"] >= 0.5: return "PASS"
        return "WARN" if m["wf_pos"] >= 0.5 and m["wf_eff"] >= 0.3 else "FAIL"
    if name == "Monte Carlo drawdown":
        return "PASS" if m["mc_dd95"] <= 0.30 else "FAIL"


def verdict(m):
    rows = []
    for name, rule, val, test in GATES:
        v = val(m)
        st = test(v) if test else _special(name, m)
        rows.append({"gate": name, "rule": rule, "value": v, "status": st})
    sts = [r["status"] for r in rows]
    return rows, ("REJECT" if "FAIL" in sts else "REVIEW" if "WARN" in sts else "CANDIDATE")
