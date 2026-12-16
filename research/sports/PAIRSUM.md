# S3 — Two-way game sum below $1 (pre-registered 17 Dec 2026, before any sum is computed)

A World NBA game has two markets, one per team. Exactly one resolves YES, so buying YES on both pays exactly $1. That is structural, with no prediction. If the two YES asks, after costs, sum below $1 during play, the pair is a riskless payout floor, like the hourly floor.

Data: the 376 cached in-game files in research/data/sports/ingame (1-minute books for both markets, from S2). No other data is read.

Cost per leg: (ask + 0.005)/0.97 + 0.01, the floor cost.
Signal: a minute where both books exist with the same slotId and the leg-cost sum is below $1.
Fill stress: the books are 1-minute, so the fill is taken from the **next** minute's asks for both legs (≈ +60 s; harsher than the floor's +5 s). Fill profit = 1 − next-minute cost sum, which can be negative.
Counting: the first qualifying minute in each game only.

Pass (for a live read-only watcher only): ≥ 10 games with a signal, fill profit summed over them > 0, and at least 3 of those games on or after 8 Dec.
Diagnostics: the distribution of the raw ask sum (min, 1st percentile, median) and displayed depth at the signal.

## Result (17 Dec 2026) — FAIL
372 games, 47,362 paired minutes. The raw YES+YES ask sum never fell below 0.985 (1st percentile 1.005, median 1.016). After costs, a signal needs a raw sum ≈ 0.95. There were 0 signals. World prices both sides of a game from one model, so there is no floor.
