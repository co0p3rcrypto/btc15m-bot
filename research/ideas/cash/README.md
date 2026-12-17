# CASH reserve replay

Run `python3 -B research/ideas/cash/replay.py` from the project root. The source URL in history.json returns daily Kamino reserve snapshots. The selected reserve is a retrospective example. The model deposits once, holds a fixed number of receipt tokens, then redeems. It rounds both conversions down and charges the full initial amount. It assumes redemption at the published rate, with no borrowing or points. Gross returns are in CASH.

June 1 through December 16, 2026 covers 198 days. One CASH accrued 0.022844 CASH before costs. At a hypothetical 0.02 CASH total cost the gain was 0.002844. The second example illustrates the whole balance and would tie up trading capital. Wallet-specific account creation, rent recovery, network fees, SOL acquisition, CASH price risk and protocol loss are outside this model. Daily available liquidity exceeded both examples at observation time. Future liquidity and rates can change.
