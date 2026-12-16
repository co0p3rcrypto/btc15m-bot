# Pre-registration S1 • World game winners against sportsbook closing lines • 16 December 2026

Frozen before computing any comparison or payoff. Inspected beforehand:
* the World sports series list and volumes;
* one NBA event's structure and 5-minute quotes (MIL at MEM, 12 Dec: World MIL 24/25¢ at tip-off);
* that ESPN's game summary carries a DraftKings moneyline (`pickcenter`) and play-by-play win probability for finished games.

## Idea

Sportsbook closing lines are the best public estimate of a game's probability. If World's market maker prices game winners away from them at tip-off by more than World's costs, buy the cheap side. The closing line is fixed at tip-off, so a decision at tip-off uses no future information.

## Rules

* **Games:** World WXNBA, WXNHL and WXNFL events with two team markets (home and away from metadata), finalized with exactly one YES. Start = event `strikeDate`.
* **Matched ESPN game:** same league, start within 30 minutes, same home team nickname (last word of the World market title, compared case-insensitively with ESPN's team name), and a DraftKings moneyline in `pickcenter`. Unmatched or line-less games are excluded and counted.
* **Fair value:** p_home = q_h/(q_h + q_a), where q is the moneyline's implied probability (vig removed proportionally).
* **Decision:** the World 1-minute book at the first minute ≥ start. For each team market:
  * cost = (YES ask + 0.5¢)/0.97 + 1¢;
  * edge = fair − cost;
  * require depth ≥ $1 and cost within 15–85¢.
  * Buy the single team with the larger edge if edge ≥ E. E ∈ {3¢, 6¢}, two variants. One attempt per game.
* **Fill:** at the next minute's ask (the price history is at 1-minute resolution). Reject a rise above 3%. The stress variants are +1¢ and a fill two minutes later.
* **Result:** the World settlement of the team market.
* **Report:** per league and pooled — trades, mean profit per $1, a t-statistic over games, and the same with +1¢. Also report the mean absolute gap between World's mid and the fair value at tip-off, as a calibration measure.
* **Pass (pooled):** ≥ 60 trades, mean > 0 at +1¢ and with the delayed fill, t > 2.4 at +1¢, and positive in both halves by date (split at the median game date).
