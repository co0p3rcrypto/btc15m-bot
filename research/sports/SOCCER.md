# S5 — Soccer 3-way prices at kickoff (pre-registered 17 Dec 2026, before any soccer price or result is read)

World lists 3-way match markets (home, draw, away) for the EPL, La Liga, Bundesliga, Serie A, Ligue 1, UCL and MLS, about 1,000 finished matches from 19 Aug. They were never tested: S1 covered NBA, NHL and NFL only. Draws and longshots are the classic mispricing in soccer betting. This test is reference-free: it buys at World's own kickoff ask.

* **Data:** every finished event in those 7 series with exactly 3 active-at-the-time markets and exactly one YES. Price = the World 1-minute book (price-history, resolution 60). Signal time = kickoff (event strikeDate) − 300 s. Fill = the ask at kickoff − 240 s (+60 s stress). An outcome is skipped if it has no ask or < $1 displayed.
* **Cost:** (ask + 0.005)/0.97 + 0.01 per $1-share leg. Stress adds +1¢ to the ask. Profit per bet = 1[win] − cost. Bands: ask 5–90¢.
* **Variants (5):**
  * draw;
  * home;
  * away;
  * favourite (lowest-cost leg among the 3 with the highest ask);
  * longshot (the leg with the lowest ask).
* **Split:**
  * design = kickoff before 1 Nov 2026;
  * later = 1 Nov onward.
* **Design screen:** ≥ 100 bets, mean profit > 0 at base and with +1¢ stress.
* **Later pass:**
  * ≥ 100 bets;
  * stress mean > 0;
  * t (over bets) > 2.4;
  * sign-flip p ≤ .05/k, where k is the number of design finalists (at most 3, ranked by design stress t).

Diagnostics: per-outcome calibration (mean ask vs win rate) and the YES-ask sum per match.
