# SOL versus BTC

The chronological winner, fading the preceding SOL book level at minute seven, gained $0.592 per week on 17 design purchases. It lost $0.178 per week on 15 later purchases. Reject.

The best of 64 rules chosen after observing all the results followed SOL's one-minute movement left over after accounting for BTC at second 180. It made $14.8173 across 19 weeks on 79 simulated purchases, with 48 wins, four idle weeks and five losing weeks. The weekly mean was $0.780 and the maximum drawdown $4.10. No week reached $6. In the first nine weeks the mean was only $0.002. The later $1.480 mean is contaminated by selection. In 165,472 of 524,288 joint weekly sign permutations at least one rule matched the observed maximum. This calculation assumes independent, sign-symmetric weeks and only counts this family.

The historical seven-minute BTC portfolio in these same 19 weeks moved from $3.708 to $4.408 per week when including this SOL rule. Maximum combined drawdown reached $5.05. With a one-second quote shift the incremental total across 19 weeks was just $0.291 and combined drawdown reached $9.28. These are synchronized historical offers under a shared cash limit, with no executable DFlow evidence. No live or paper change is justified.

From the repository root run run.mjs, selection.mjs and extension.mjs in this directory with Node 24. The first uses the original SOL, BTC and printstudy caches. The extension uses WXSOL15M historical files and SHA-256 checked Binance BTCUSDT and SOLUSDT one-second spot archives for December 14–16 in research/data/solrelative. The historical SOL outcomes were already cached. The additional order books were acquired after the extension rules were fixed.

## Additional 64 hours

Of 256 new books, 255 contained at least one synchronized pair. At the original timing the residual rule attempted five purchases and won both accepted ones for +$1.574 total. The path rule went one for two for −$0.061. Neither reached 15 trades. After a one-second shift, the two original winning residual markets dropped out before the limit order. A different December 14 23:00 UTC NO order filled and lost $1.01. A December 16 07:30 UTC YES offer exceeded the original limit by only 0.00000001 and remained rejected. The [recorded traces](extension.json) retain these differences. Do not round a limit upward to recover an apparent win.
