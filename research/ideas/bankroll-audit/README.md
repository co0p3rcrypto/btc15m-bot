# SPOTTER bankroll audit

The comparison uses $23.50 starting cash and $1 stakes where the source replay supports them. Time splits, price sources and daily caps differ across older studies. The weekly ledger preserves these differences. All World book returns below are simulated. The archive includes both design and later results, even when a rule failed the design screen.

## Later replay comparison

| Rule | Base CASH/week | Extra 1¢ per share | 10 s | Decision |
|---|---:|---:|---:|---|
| Recross fade with no worse effective entry price | 1.67 | 1.55 | 1.94 | Reused history, only 38 stressed design fills |
| Frozen Grade A, historical book | 1.64 | 1.33 | 1.76 | Historical control, selected inputs, $9.09 later drawdown |
| Recross fade | 1.46 | 1.17 | 1.52 | Design stress lost money |
| Prior settlements surprise fade | 0.67 | 0.21 | -0.46 | Failed earlier and at 10 s |
| Grade A reselected on books | 0.66 | 0.03 | 0.11 | Earlier base lost money |
| Reddit pullback adaptation | 0.63 | 0.43 | See ledger | Failed original gates |
| Fade three-minute World swap imbalance | 0.61 | 0.31 | See ledger | Failed original gates |
| New, recross fade with narrower spread than opposite side | 0.47 | 0.39 | 0.51 | 27 design and 82 later base trades |
| New, fade an incomplete BTC retracement | 0.45 | 0.28 | 0.44 | 2 design and 23 later base trades |
| New, follow a forceful recross | -0.14 | -0.18 | -0.36 | 6 design and 30 later base trades |

The strongest comparable row above averages less than $2 per week, hit $6 in only two of 13 base weeks, and has a stressed 95% interval of −$0.75 to +$3.84. All three new tests used reused outcomes. None passed. A subsequent genuinely untouched block and exact $1 router quotes are still needed.

## Other results and units

* Legacy chart results must retain their evidence tier. The original Grade A chart control reported $1.42/week for the earlier 13 weeks, versus $0.49/week repricing the frozen tickets on historical offers with realistic refusals. Do not infer execution from chart marks.
* Funding, depth, stalled repricing, matched Polymarket and Kalshi signals, fair value, learned settlement probabilities, short-horizon repricing, basis, peer positioning and related maturities are recorded in the source inventory. A blank weekly row means there was no recognized dollar account series, often because the variant failed design or the source uses per-trade or per-share units.
* Fixed $1 per-leg payout coverage gave $0.80 total conditional surplus, about $0.04/week. The split-dollar variant gave $1.73 total, roughly $0.09/week at $1 total over the same 19-week span. Both found zero valid pairs over the subsequent 330 coin-hours. Both legs would need to fill. Equal-share and $10-per-leg opportunity metrics use different sizing.
* Seven-pair perp pullbacks and the 24,420 distinct strategy-factory paths yielded no qualified result. Stock-perp results with unavailable data cannot be evaluated. Binance BTC/ETH carry implies roughly $0.017/week on the bankroll, above neither exchange minimum. CASH lending implies roughly $0.019/week before costs and uses the entire balance. These are contextual comparisons outside the World trading ledger.
* Weather, sports, longer-duration World divergence, thinner series, and external-market signal tests retain source results with their native per-ticket or per-share units. Multiplying average payoff by assumed trade counts would ignore date, capacity, and account limits.

## Complete source inventory and reproducibility

Run `node research/ideas/bankroll-audit/new.mjs` then `node research/ideas/bankroll-audit/inventory.mjs` from the root. The archive index lists tracked JSON under research and the root backtest reports. The weekly ledger extracts only records containing numeric weekly results, trade or win/loss counts, and drawdown. The JSON path identifies each row's source, scenario and period. Printed averages include every week in the original arrays. The rows include repeated variants, design data and stress runs. They are an inventory, not a count of distinct hypotheses or a pooled profit estimate. Inspect each source for stake, cost assumptions, liquidity evidence and eligibility before comparing.
