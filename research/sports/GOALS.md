# S6 — Buy the scoring team just after a goal (pre-registered 17 Dec 2026, before any in-game soccer book is read)

A soccer goal is a sudden jump in win probability. If World's quotes are slow to reprice, buying the scoring team's YES soon after the goal (from a public live score) captures the lag. It's a stale-quote test, not a forecast.

* **Data:**
  * World 3-way events from S5 (the 7 leagues), with 1-minute books (price-history, resolution 60) from kickoff to kickoff + 150 min for all three markets.
  * ESPN `summary` keyEvents with `scoringPlay` and `wallclock` (W).
  * Match the ESPN game by league, kickoff within 30 minutes, and home-team name. A match is used only if the ESPN goal count equals the number of scoring plays and the World result is consistent with the ESPN final score. Own goals count for the team credited by ESPN.
* **Entry:** buy the scoring team's YES at the first World book minute with ts ≥ W + D, where D ∈ {60 s, 120 s} (2 variants). Fill = the next book minute's ask (≈ +60 s more). Ask 5–90¢, ≥ $1 displayed. Cost = (ask + 0.005)/0.97 + 0.01, plus 1¢ for stress. Profit = 1[that team's market resolves YES] − cost. Every goal is a bet, as long as no earlier bet in the same match is still open on the same team.
* **Split:** design = kickoff before 1 Nov; later = from 1 Nov.
* **Gates:** design ≥ 100 bets with base and stress mean > 0. Later: ≥ 100 bets, stress mean > 0, t > 2.4, sign-flip p ≤ .05/k.
* **Diagnostic (no trading):** how much of the move has happened by W + 60 s, from the scoring team's ask at W − 60 s, W + 60 s and W + 300 s.

## Result (17 Dec 2026) — FAIL
* **Matches:** 1,042 World matches, 982 matched to ESPN; 850 have goal counts and results that agree; 2,600 goals.
* **Speed:** by goal + 60 s, World has already made a median **98%** of the move it shows by goal + 300 s.
* **Design (to 1 Nov):**
  * D = 60 s: 619 bets, −4.6¢ per $1 (stress −5.6¢, t −3.1);
  * D = 120 s: 616 bets, −4.5¢.

World reprices goals within the minute. A public score feed is too slow, and buying after the jump pays the ~3% overround.
