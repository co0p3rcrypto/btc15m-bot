# X4 — Self-crossed book: YES + NO of one market below $1 (17 Dec 2026)

Buying YES and NO of the same market pays exactly $1, with no prediction and no shared-close assumption. An exploratory count (already seen, stated plainly): 26 of 17,472 cached WXBTC15M windows (Jun–Dec) had a second where the floor leg-cost sum (ask + 0.005)/0.97 + 0.01 per side was below $1. The minimum raw sum was 0.63. Nothing else had been looked at: not the timing, the +5 s fill, the depth or the dates.

The rule is frozen before reading those. Same as the floor rule (X2):
* first such second per window;
* both sides need ≥ $1 displayed;
* fill at +5 s (also +10 s);
* profit = 1 − fill cost when the fill cost is still below $1.

Pass, for a live read-only watcher only: ≥ 10 filled windows at +5 s since 1 Oct, and total profit at +10 s > 0.
Diagnostics: second-in-window distribution, depth, and the same scan on WXBTC5M and WXBTC60M cached books.

## Result (17 Dec 2026) — FAIL
WXBTC15M had 26 one-second crossings and WXBTC5M had 9. **None was still crossed at +5 s or +10 s.** The last was 15 Aug, with none since October. These are one-tick glitches, not something that can be traded.
