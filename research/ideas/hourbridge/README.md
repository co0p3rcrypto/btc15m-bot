# World hourly comparison

**Reject all 32 rules.** Thirteen July to 14 December 2026 UTC includes 22 full weeks and 3,696 hours. At least one paired snapshot was available for 3,036 hours and a spread of four cents or less occurred in 1,726. In 668 hours at least one of the 32 rules triggered. Historical records were checked against the market identities, opening prices, final prices, outcomes and published closure times. Missing quotes never filled.

No rule qualified in the first 11 weeks. Nine rules had the minimum 20 fills there. Each exceeded $5 drawdown and lost after removing its best five gains. No later result can replace the empty initial selection.

After seeing both halves, the best average belonged to following a quarter-hour surprise after the hourly quote had moved at least eight points in the same direction, conditioned on a two-cent pullback. There were 15 purchases and 11 wins, $6.96 total, $0.316 per week, $2.02 maximum drawdown, 15 idle weeks, one losing week and no $6 week. Five additional seconds cut this to $0.088 weekly and another two cents per share on top of the delay left $0.058. Removing the five largest wins left $0.026 weekly in the original simulation. An exact joint sign reversal on 11 two-week blocks gave a 0.90625 upper tail for the best total across the family, assuming independent symmetric blocks.

The higher-frequency moving-strike rule with a six-point minimum and no discount took 116 trades. It lost in the second half, lost under a one-cent stress overall and had $24.50 drawdown from peak, greater than the opening account. Do not add either rule to the paper account.

Run `node research/ideas/hourbridge/fetch.mjs`, then `node research/ideas/hourbridge/score.mjs` from the repository root with the earlier BTC minute and hourly labels and printstudy cache. The second command caches closure times on first use. Use `node --test research/ideas/hourbridge/*.test.mjs` for logic tests. See PROTOCOL.md for fixed screens and the full results.json for rejected entries, daily reservations and paths. All values are simulated, with no request-specific router quotes or real trades.
