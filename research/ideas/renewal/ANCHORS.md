# Alternative reference prices

Exploratory study on reused history. Freeze these ideas before comparing. Keep every original signal exclusive. Use an alternate reference for counting three crossings, latest at 270 or later. Hypothesis is that choppy markets near a different reference can also overshoot. Compare 15, 30, 90 and 120 second pre-open means, last pre-open close, pre-open minute median, first 30 seconds after open, and average of the pre-open and first post-open minute. For the latter two count crossings only after the reference becomes known. Also try consensus among at least two, or three, of the four alternative pre-open means without disagreement. Test a separate rule that follows the side with longer residence time when the two most recent excursions have durations below 30 seconds and at least two changes occurred. No inactivity filter.

Use the same 4 cent discount at seconds 305 and 315. Require the three quotes to be present. Simulate full limit and five extra seconds of latency. Compare standalone and shared ledger. Report both halves, remove top two incremental winners and test paired incremental profit over 13 two-week blocks accounting for all alternatives. Require positive incremental net in each half, under both stresses and without top two wins, at least 20 extra trades, no lost primary entries or cash blocks. Report failures. Passing this screen is exploratory only.

## World book paths

After the reference alternatives failed, test midpoint swings using only synchronized same-slot World quotes with at most six cents of combined spread. Require at least 240 usable seconds and no gap over ten seconds including endpoints. Use symmetric bands of 2, 4 and 6 cents about 50%. At least three changes and a last change within 30 seconds. Compare fade, follow, fade when spot is opposite the excursion, fade when it agrees, and fade when spot has recrossed at least twice. Independently test a failed breakout (at least 10 cents away from 50 at 270, back inside 3 cents at 300) and a new breakout (the reverse). Test both continuation and reversal. Same execution and screen as above. These 19 comparisons share history.

## Breakout neighborhood

Follow up the 13-trade book breakout. Keep quiet start within three points of 50%, then require an excursion of 6, 8, 10 or 12 points over 15, 30, 45, 60 or 90 seconds. Also test a median filter with three completed seconds ending at each endpoint. Original coverage checks stay fixed. Show all 40 combinations and their joint comparison. These overlap the initial search. Never treat these as independent confirmations.

## Entry mechanism

Discount selection may work against continuation. Hold the original 30 second window fixed. Compare 0, 1, 2 and 3 cent discounts on raw and median breakouts at 8 and 10 points. Separately require spot movement in the same direction over the observed 30 seconds. Primary discount stays at four cents. Use the shared account and prior screen.

## Fixed checkpoint follow-up

Choose the 30-second raw 8-point breakout with two-cent discount and no spot filter, highest base gain among screens. Fetch 0–315 World snapshots from Dec 14 08:30 through Dec 17 00:00 UTC. Use the same 254 markets as the earlier primary checkpoint. The primary outcomes are already known. No tuning or replacement after this check. Confirm finalized outcomes only for eligible trades. Follow-up data is partial and cannot support weekly inference.

## Outcome

Five of 32 entry mechanisms cleared the exploratory screen. The selected rule follows the sign of the World midpoint minus 50% at second 300 after moving from within 3 points of 50% at 270 to at least 8 points away. Both the trigger and execution ask must be at least two cents cheaper than the decision ask. Coverage filters above apply. Never trade this on a primary signal, even if the primary fails to fill.

Standalone 34 trades, 24 wins, +7.782197 CASH. Combined 81 trades, +43.968717 over 26 weeks. Seven previously idle weeks covered. The first half contributed only about 11 cents of the improvement. One-sided maximum incremental gain sign-flip diagnostic under joint sign symmetry, 13 adjacent two-week blocks across all 102 variants, p = 0.8811. Prior research adds selection bias. No valid evidence of superior future performance. No live quotes.

Dec 14–16 partial checkpoint had 168 non-primary markets with sufficient path coverage, two signals and zero companion entries. Primary replay matched +2.226311 CASH exactly. The 13-week frozen primary comparison remains unchanged.

Run with Node 24 from the project root. Under research/ideas/renewal run panel.mjs and book-path.mjs to prepare local caches. Then run anchors.mjs, book-study.mjs, breakouts.mjs, entry.mjs and selection-audit.mjs. Run load-check.mjs then check-breakout.mjs for the December checkpoint. These last two use public read-only requests. Tests use entry.test.mjs.
