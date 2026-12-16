# RESULTS — sports2 (2026-12-17). Verdict: NO-GO. 0 of 6 pre-registered variants pass.

Rules are in PREREG.md, written before outcomes. Bonferroni k = 6, α = 0.0083. Profit is per $1 staked, with cost c(a) = (a+.005)/.97 + .01 at the T-5min ask; stress is +1¢.

## Coverage
| series | past events | with T-5 quote, settled | ESPN matched | DK close ML |
|---|---|---|---|---|
| WXNCAAMBB | 1120 | 874 | — | — |
| WXNCAAFB | 901 | 767 | — | — |
| college total | 2021 | 1641 | 1619 | 1599 |
| ATP+WTA match | 186 | 175 | n/a | n/a |
| UFC+boxing | 183 | 155 | n/a | n/a |

- Exclusions: 396 events had no T-5 quote and 22 were unsettled.
- World books are a bot quote: a fixed 1.5¢ spread with exactly $10 on the ask. Capacity is about $10 per side per game.

## Pre-registered tests
| V | rule | design n / mean / +1¢ | later +1¢ n / mean / t / p | pass |
|---|---|---|---|---|
| V1 | DK close no-vig, edge ≥3pt | 2 / +74.9¢ / +68.8¢ | 1 / −100¢ / – / 1.0 | fail (n) |
| V2 | DK close, ≥6pt | 2 / +74.9¢ / +68.8¢ | 0 | fail (n) |
| V3 | DK OPEN, ≥6pt | 43 / +16.3¢ / +11.9¢ | 45 / −18.9¢ / −1.03 / .84 | fail |
| V4 | ESPN wp0, ≥6pt | 132 / −21.5¢ / −23.2¢ | 118 / −24.2¢ / −2.43 / .99 | fail |
| V5 | buy World favourite, c∈[.80,.97] | 288 / −5.4¢ / −6.4¢ | 285 / −8.7¢ / −3.30 / .999 | fail |
| V6 | buy longshot, c≤.20 | 328 / −53.6¢ / −57.6¢ | 243 / −46.7¢ / −3.91 / .9999 | fail |

- V5 by group: CBB −5.6¢, CFB −6.3¢, tennis −4.4¢ (n 64), MMA −17.3¢ (n 35).
- V6 by group: CBB −59¢, CFB −49¢, tennis +18¢ (n 30), MMA +48¢ (n 10). The tennis and MMA samples are too small to mean anything.

## Why there is no edge
- **World tracks DraftKings closely.** At T-5, mean |World mid − DK close no-vig| = 1.20 pts (median 1.07, p90 2.24, n = 1590). The cost hurdle is about 4.5 pts near 50¢, so V1/V2 found only 3 qualifying games in 1600.
- **World follows DraftKings with a lag but closes the gap.** At T-6h the gap is 1.66 pts. From T-6h to T-5 World moves 1.0 pt on average, against a 3.3-pt open→close move on DraftKings; the correlation between the two moves is 0.35. The stale open line (V3) is no help.
- **World is as well calibrated as DraftKings.** On common games (post-hoc), Brier scores are:

| | World | DraftKings | ESPN |
|---|---|---|---|
| CBB (n 834) | .1752 | .1753 | .1797 |
| CFB (n 751) | .1643 | .1647 | .1753 |

## Calibration (World T-5 mid vs win rate)
College basketball (n per bucket 126–235):

| bucket | .0-.1 | .1-.2 | .2-.3 | .3-.4 | .4-.5 | .5-.6 | .6-.7 | .7-.8 | .8-.9 | .9-1 |
|---|---|---|---|---|---|---|---|---|---|---|
| World p | .043 | .147 | .252 | .352 | .456 | .544 | .648 | .747 | .852 | .957 |
| won | .012 | .183 | .257 | .372 | .487 | .511 | .622 | .741 | .824 | .983 |

College football (n 142–161 per bucket):

| bucket | .0-.1 | .1-.2 | .2-.3 | .3-.4 | .4-.5 | .5-.6 | .6-.7 | .7-.8 | .8-.9 | .9-1 |
|---|---|---|---|---|---|---|---|---|---|---|
| World p | .052 | .153 | .250 | .350 | .444 | .552 | .649 | .750 | .848 | .948 |
| won | .045 | .124 | .243 | .346 | .387 | .603 | .665 | .756 | .873 | .949 |

- **Tennis** (n 175, Brier .183) and **UFC** (n 155, Brier .233) are noisy, with no monotone bias that n can support.
- **Longshot bias in college basketball** (4.3% priced, 1.2% won) is real but only usable by selling longshots, i.e. buying the 90%+ favourite. That costs ≈ $1.00 per share at those asks (1.031·p + 1.5¢), so it can't be harvested.

## Structural check (live snapshot 2026-12-16, `structural.mjs`)
- **NHL conference vs champion.** The cheapest pair (YES conference + NO champion, same team) costs 1.015 raw and 1.077 all-in. No champion YES bid is above a conference YES ask (0 of 18).
- **Futures YES overround:** 6–34% (NHL champion 1.335, NBA 1.30, NFL 1.30, EPL 1.22, MLS 1.06).
- **NO side** is only partly quoted (e.g. 18 of 32 in NHL champion), so an all-NO basket can't be built.

## Post-hoc leads (weak, not pre-registered, do not trade)
"Fade ESPN" (the mirror of V4: bet against the side ESPN wp0 favours by ≥6 pts) gives:
- CFB: +20.0¢, t = 2.31, n = 105.
- CBB: −7.6¢, t = −0.99, n = 144.

This is one slice of a post-hoc look, the sign flips across sports, and wp0 in football is taken at the kickoff play. It is consistent with ESPN's pre-game model being worse than the market (see the Brier scores), not with World mispricing. If anyone wants it, pre-register it as a fresh forward test on next season's CFB.

## Not done
- NHL/NFL in-game (scoring-event reaction): not run. Soccer goals were repriced within 60 s and NBA in-game was well calibrated, and this book is a feed-driven bot with $10 depth, so the expected value of the test is low.
- Tennis and UFC have no free bookmaker reference (ESPN does not cover the Challenger events World lists).
