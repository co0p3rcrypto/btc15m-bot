# Pre-registration S2 • NBA in-game: World against ESPN live win probability • 17 December 2026

Frozen before reading any in-game World book or ESPN win-probability series. S1 showed World matches DraftKings within 0.8 points at tip-off (1096 games). This tests whether World's in-game market maker lags the play-by-play state.

## Rules

* **Games:** NBA games matched in S1 (World WXNBA, two team markets, finalized).
* **Data:**
  * World 1-minute books from tip-off to tip-off + 4 h.
  * ESPN game summary `winprobability` (home win %, per play) joined to `plays` wall-clock times.
* **Decision minutes:**
  * From tip + 5 min, every World minute while the game is in progress (before the last play's wall-clock time).
  * ESPN state at decision minute τ = the last play with wall clock ≤ τ − 30 s (latency allowance).
  * fair(home) = ESPN home win %, and fair(away) = 1 − that.
* **Signal:**
  * edge = fair − [(ask + 0.5¢)/0.97 + 1¢] for each team;
  * depth ≥ $1;
  * cost within 15–85¢.
  * Buy the larger edge if ≥ E, E ∈ {5¢, 10¢}. Use the first qualifying minute; one attempt per game.
* **Fill:** at the next minute's ask; reject a rise above 3%. Stress: +1¢, and a fill one minute later.
* **Result:** World settlement.
* **Pass:**
  * ≥ 60 trades;
  * mean profit > 0 at +1¢ and with the delayed fill;
  * +1¢ t > 2.4;
  * positive in both halves split at the median game date.

ESPN's win probability is a model, not a price. A pass would show World lagging or disagreeing with ESPN in a way that pays.

## Result (scored 17 Dec, 372 games)

**Fail.**
* E = 5¢: 234 trades, +4.2¢ base but +1.7¢ at +1¢ (t 0.23). Halves −12.8¢ and +13.5¢.
* E = 10¢: −9.0¢, t −1.22.
* ESPN's probability sat 12–17 points above World's ask on the chosen side, yet that side won only 48–53% at an average price of about 50¢. World's in-game prices beat ESPN's model.
