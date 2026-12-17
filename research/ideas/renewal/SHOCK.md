# SOL shock transfer

Standalone BTC 15-minute paper study on reused 19 weeks ending December 14 08:00 UTC. At second 300 require BTC midpoint 40–60%, spread at most six cents. Standardize SOL and BTC log moves by trailing 30 completed pre-open one-minute returns scaled to lookback. Use 15, 60 and 180 seconds. Require SOL magnitude at least 1.5 or 2.5 standard deviations. Test BTC quiet (under half a standard deviation) and BTC opposing SOL (at least half). Follow and fade SOL separately. Enter once at 5 seconds with ledger costs. Stress 10 seconds and one cent. Require at least 30 fills, positive first nine and final ten weeks, both stresses, and positive without best five wins. No adjustment to frozen rule.

## World path persistence

Second study. No spot input. Sample rounded World midpoints every ten seconds from 180 through 300, requiring all 13 observations. Divide net movement by total absolute movement. Require at least 10 points of total movement and absolute net move of at least 5 points. Test directional efficiency >=0.65 or <=0.2 separately, with endpoint 40–60%, 30–40% or 60–70% (outer two pooled). Follow and fade. Same account and stresses, 26 weeks split in half.

## Findings

Zero of 24 SOL shock variants passed. All five with 30 or more trades lost money. Zero of eight midpoint efficiency variants passed. Fading a smooth inner move earned 0.074 per week on 87 entries but fell to 0.001 with another cent and -0.243 at ten seconds. Following choppy inner moves caused 315 funding blocks. No promotion.

Run shock.mjs and efficiency.mjs from repository root using the research/ideas/renewal/ prefix. The separate live-paper.mjs runs the exact frozen strategy on completed markets from December 17 05:00 UTC, with read-only public data and local caching. The first 14 windows produced zero trades. This is a manual scorer and does not place orders.
