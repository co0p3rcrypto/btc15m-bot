# Frozen BTC paper rule, December 17

The reference implementation is frozen.mjs. Use the original rounded midpoint series from book-path.mjs through second 300 only. Check signal and trigger after second 305 closes, execute once at the end of 315 with the original ledger. Hold to settlement. Use $23.50 initial, $1 plus one cent overhead, $5 daily gross including reservations, 70 cent effective price cap. No tuning, live orders or substitution of missing quotes. Historical fingerprint is 72 trades, 53 wins, 52.410428 net across 18,107 windows. No claim of validation. Keep separate from the earlier prospective primary study.

## Independent research

Test cross-asset market breadth from ETH, SOL, XRP and HYPE on the same quarter-hour ending on the hour. Use 19 complete weeks ending Dec 14 08:00 UTC. At seconds 180, 300 and 480 read all four midpoints from ten seconds earlier. Require synchronized two-sided quotes and combined spread <=6 cents. Test unanimous direction above 55 or below 45 percent, and unanimous changes over 60 seconds of at least five points. Require BTC midpoint within 40–60 percent. Follow or fade each independently. Execute BTC only after five seconds with standard drift and cost gates. Check ten seconds and an extra cent. No frozen rule dependency. All 12 tests reported. Signal independence does not imply uncorrelated returns.
