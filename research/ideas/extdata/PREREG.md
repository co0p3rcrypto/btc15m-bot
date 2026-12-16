# Pre-registration • external data the World market maker probably ignores • 17 December 2026

Frozen after design-period exploration only (`explore.py`, `explore.json`; windows before 14 Sep 2026 08:30 UTC = SPLIT 1789374600). No World book, mid or outcome after SPLIT had been read when this file was written; `mids-later.json` did not exist. Outcomes 15 Jun – 14 Dec 2026 have been reused by pre-registrations 1–23, so the later half is a chronological validation set, never an independent experiment.

## What exploration showed (design only, ~62 feature × second tests, so about 3 |t| > 2 expected by chance)

* Target: residual = 1[up] − World YES mid (book second s, both sides, protocol 9 validity). s = 60: 5,365 windows; s = 300: 5,008.
* Coinbase premium (ln Coinbase BTC-USD close − ln Binance BTCUSDT close, 1 min): its change over the last 5/15/60 completed minutes correlates positively with the residual at s = 60 (t = 2.89 / 2.96 / 2.48, Q5 − Q1 ≈ +6 pts, se 2.1). Not at s = 300 (t −1.7 … +0.4).
* Binance account long/short ratio, 60-minute log change: t = −2.04 at s = 60 (fade). OI 15-min change t = −2.15 at s = 60. Neither at s = 300.
* Deribit DVOL: no directional relation (|t| ≤ 1). Against the favourite residual, implied-over-30-min-realised t = +2.04 at s = 300 (favourites under-priced when IV ≫ RV); +0.25 at s = 60.
* Approximate design net per trade in the best tails, from mid ± half spread, was −0.04 … +0.04 with se 0.03–0.05: no tail clearly clears cost.

## Variants (4, fixed)

Features from `features.py` (unchanged after this file). Minute data use candles ending at or before t + s; positioning metrics the 5-minute stamp ≤ t + s − 300; DVOL candle stamped T known at T + 60. Cuts are the design-period quantiles over windows with a valid mid, frozen here:

1. **CB premium 5 % tails, s = 60.** dprem15 ≥ 0.501381 → buy YES; ≤ −0.482938 → buy NO.
2. **CB premium quintiles, s = 60.** dprem15 ≥ 0.248936 → YES; ≤ −0.250606 → NO.
3. **Account long/short fade, s = 60.** dacctls60 ≤ −0.0189768 → YES; ≥ 0.0203468 → NO.
4. **DVOL rich, s = 300.** ivrv30 ≥ 0.891281 → buy the World favourite (YES if mid > 0.5, NO if mid < 0.5, skip 0.5); mid from book second 300.

## Economics and gates (protocol 9, `research/books/ledger.mjs`, unchanged)

* Intent at book second s, decision t + s + 1, fill at the displayed ask 5 s later; worst price (ask + 0.005 + stress)/0.97, band 15–70¢, $1 + 1¢ reserve, 3 % drift rejection, depth ≥ $1, $5 daily gross cap, one attempt per window, refusals counted. Stress: +1¢ per share; 10 s delay.
* **Design screen** (15 Jun – 14 Sep): ≥ 60 fills, base mean > 0, +1¢ mean > 0, ex-best-5 > 0. Up to three finalists ranked by +1¢ weekly t.
* **Later** (14 Sep – 14 Dec), finalists only: ≥ 60 fills, +1¢ and 10 s weekly mean > 0, +1¢ weekly t > 2.4, exact sign-flip p on +1¢ weekly P&L ≤ 0.05/4, base ex-best-5 > 0, no funding block. A pass qualifies only for prospective paper observation.
* If no variant passes the design screen, nothing is scored on later data.

## Descriptive only (cannot be tested)

US equity index futures at 1 minute (Yahoo keeps only the last 30 days, all after SPLIT) and Binance `openInterestHist` / ratio REST endpoints (30 days, after SPLIT; the full-history daily metrics archive is used instead). Deribit 25-delta skew has no free historical endpoint. Any post-SPLIT descriptive look happens only after the scoring above.

---

## Addendum after scoring (17 Dec 2026; added after the run, nothing above changed)

* Design (`score.mjs`, `results.json`): CB 5 % tails 275 fills, +$1.65/wk base, +$1.12 at +1¢, t 1.02, ex5 +0.33 → only finalist. CB quintiles −$0.01/wk at +1¢; account LS fade −$1.75; DVOL rich favourite −$0.41.
* Later, CB 5 % tails: 150 fills, 68 won, −$1.74/wk at +1¢, −$1.77 at 10 s, t −1.97 → **fail**. No pass.
* Post hoc, descriptive (`explore_later.py`, `es_desc.py`): the CB premium relation vanished later (dprem15 t +0.93 at s = 60). Account LS change stayed negative (t −2.31 at s = 60, −2.95 at s = 300) but Q5 − Q1 is only ≈ 2.5–3.8 pts, below the ≈ 4-pt round-trip cost. ES=F 15-minute move, last ~3.5 weeks only (Yahoo keeps 30 days of 1-minute bars): r = −0.12, t −4.48 at s = 300 (≈ 1,380 windows), −2.97 controlling for BTC's own 15-minute move, negative in all 4 weeks. Found after several looks on reused outcomes. It can only be tested prospectively: fix a rule before collecting ES 1-minute data from 18 Dec 2026 onward (Yahoo must be pulled at least every 30 days).
