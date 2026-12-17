# Afternoon temperature analogs

**Reject for $23.50.** The 18 fixed comparisons in [the protocol](PROTOCOL.md) all miss the 15-settlement minimum. The two local weeks of World data are 2–8 and 9–15 December 2026. This is a historical screen on previously examined events.

The sole positive base rule bought a higher temperature bucket at 13:00 local if it was still warming and the estimated edge was at least 12 percentage points. Of 238 city-days, 234 had a forecast, 203 met the condition, 202 had a matching target and 72 had a qualifying ask. Fourteen possible orders yielded two risk refusals, four price refusals and one missing quote. Two of the seven remaining tickets won. Net was +$0.909 in the first week, −$0.765 in the second and +$0.144 in total. An extra cent turned that into −$0.116 over the two weeks. Removing the two wins lost $5.05. The 17:00 cooling rule illustrates why the setup is scarce. Of 127 cooling days only one had a qualifying offer and none filled.

Each rule has its own account, starting cash and $1 nominal simulated positions. The 15:00 NO rules still had one Chicago contract pending at the first audit. Its $1.01 stays reserved and is included in downside. Late settlement can make otherwise eligible orders unavailable. The 146 non-finalized outcomes at that snapshot stay in the opportunity set. No result is annualized or added to BTC. Two-sided book sensitivities are separate. The historical best ask is a proxy. Availability in real time, executable routing and the station's final maximum are not guaranteed by the observations.

## Reproduce

Run from project root with NumPy and Node 24. The historical World books and recent station CSVs are the same ones used by the earlier weather work. Public reports are from the [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/request/download.phtml). Source observations can be revised. The result records SHA-256 hashes for both weather inputs and the World settlement snapshot.

```sh
python3 -B research/ideas/afternoon/stations.py
python3 -B research/ideas/afternoon/test_analog.py
python3 -B research/ideas/afternoon/analog.py
node --test research/ideas/afternoon/replay.test.mjs
node research/ideas/afternoon/metadata.mjs
node research/ideas/afternoon/score.mjs 1797541796
```

Use the new snapshot epoch from the metadata filename for an updated audit. The last command above explicitly uses the original cached snapshot. The model reads station records alone and trains only through November. The event selector reads the offer book and forecast. The cash simulation reads World results only after selection. Calendar week profit is attributed to the city-day, while risk and free cash change at simulated settlement time.
