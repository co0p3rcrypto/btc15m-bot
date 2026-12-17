# Alternate-currency BTC demand

**Reject.** The five-minute euro disagreement rule was the only design choice among 20 tests. In 125 design weeks its 7,060 signals produced a signed BTC log return of +0.637 basis points per observation after waiting one minute. The joint weekly sign test gave p = 0.0039. In the subsequent 52 weeks, 3,292 signals averaged −0.164 basis points (one-sided p = 0.7107). Immediate returns were also negative there. No alternative was substituted. Under the [protocol](PROTOCOL.md), no contract replay is warranted. These are price movements before any trading costs, not income.

The study used 545 verified public archives. BTCUSDC and USDCUSDT lacked January and February 2023. Partial minutes and empty intervals were excluded where required. The [input manifest](inputs.json) records the hashes. A separate local BTC minute series confirmed the delayed return calculations for all 20 rules across 84,000 design and 34,944 replication windows. Both caches refer to Binance, so this checks calculation and alignment rather than a separate venue.

From the root, run fetch.py, bars.py, routes.py, test_routes.py, score.py and check.py in this directory with Python, NumPy and pandas. The last step needs the earlier long/btc_spot.npz cache. [Full results](results.json) include idle weeks and joint design probabilities.
