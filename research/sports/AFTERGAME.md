# S4 — Quotes after the final whistle (pre-registered 17 Dec 2026, before any post-game book is read)

When an NBA game ends, the winner is known, but the World market may keep quoting until it settles. If the winner's YES ask stays below $1 after the final play, buying it is close to riskless: the only remaining risks are a scoring correction or a settlement error.

Data: the cached S2 files (research/data/sports/ingame). Each has 1-minute World books for both teams up to 4 h after tip-off, and ESPN play timestamps (`wp[].ts`). End of game = the last ESPN win-probability timestamp.

Signal: the first book minute with ts ≥ end + 60 s where the winner's YES ask, after leg cost (ask + 0.005)/0.97 + 0.01, is below $1 and has ≥ $1 displayed.
Fill stress: use the **next** minute's ask (≈ +60 s). Profit = 1 − cost, from the real World result (the market's `result` field, so ESPN is only used for the time).

Pass, for a live read-only watcher only:
* ≥ 20 games with a filled signal;
* summed profit > 0;
* no losing fill (a "winner" by result that settles NO would be a loss);
* at least 5 games on or after 8 Dec.

Diagnostics: the minutes from end to the last quote, the median winner ask in the first post-game minute, and depth.

## Result (17 Dec 2026) — FAIL
Of 376 games, only 54 still had a winner quote after the last play. Quotes stop a median 0.7 minutes after the end. The first post-game ask (≥ 60 s after the end) had a median of $0.99. There were 2 signals and 1 fill (+$0.04). World pulls or reprices the book as soon as the game ends.
