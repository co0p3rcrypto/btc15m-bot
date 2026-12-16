# ES fade — frozen rule for an independent test (17 Dec 2026, before any Dukascopy or forward data is read)

**Origin (post hoc, stated plainly):** after the PREREG.md variants failed, a descriptive look at Yahoo ES=F 1-minute bars (18 Nov – 15 Dec, after the split, ~1,380 windows) found that the S&P futures' 15-minute move predicts the WXBTC15M residual (1[up] − World mid) with the **opposite** sign:
* at s = 300, r = −0.12, t = −4.5;
* top-minus-bottom quintile gap = −12.5 points;
* negative in all 4 weeks.
That sample is therefore used up. This sheet fixes one rule and tests it on S&P data nobody has looked at.

## Rule (one variant, no tuning)
* **Index series:** 1-minute last prices of a US S&P 500 feed, taking the last tick in each minute.
* **Feature at window t:** L = the last complete minute before second 300 of the window. x = (ln P[L] − ln P[L−15]) / (σ₁ · √15), where σ₁ is the standard deviation of 1-minute log returns over the 120 minutes ending at L.
* **Validity:** require a price in each of the 16 minutes L−15 … L and at least 100 of the 120 minutes for σ₁.
* **Signal:**
  * x ≥ +0.80 → buy WXBTC15M **NO**;
  * x ≤ −0.80 → buy **YES**.
  * ±0.80 is the rounded 20/80 quantile of the discovery sample (−0.815, +0.741).
* **Execution and economics:** Protocol 9, unchanged from extdata/score.mjs:
  * `intent` at s = 300 (5 s fill, 3% drift refusal, ≥ $1 displayed);
  * replay with $1 stake, $23.50 start, $5 gross daily cap;
  * +1¢ stress and 10 s slow fill.

## Test 1 — history (this is the independent test)
* **Data:** Dukascopy USA500.IDX/USD ticks, 15 Jun – 17 Nov 2026 (START up to the day before the discovery sample). Every window in that range is scored.
* **Pass:**
  * ≥ 150 fills;
  * +1¢ stress mean per week > 0 with t > 2.4;
  * sign-flip p ≤ 0.05;
  * the 10 s fill also positive.
* **Diagnostic:** r(x, residual) at s = 300 on the same windows (expected negative if the effect is real).

## Test 2 — forward
If Test 1 passes, the same rule runs as a paper tracker on Hyperliquid `xyz:SP500` minute prices. It needs ≥ 150 forward fills before any money is considered.

## Amendment (17 Dec, before any replacement data is read): Test 1b with Yahoo 5-minute bars
Dukascopy blocked every request for over 2 hours, so Test 1 could not run (0 files fetched). The replacement independent sample is Yahoo `ES=F` **5-minute** bars, which Yahoo keeps for 60 days. The window is from the first available bar (~18 Oct) to 17 Nov 23:59 UTC, which ends before the discovery sample starts on 18 Nov.

Adapted feature (5-minute data):
* L = the 5-minute bar ending at window second 300.
* x = ln(P_L / P_{L−15 min}) / (σ₅ · √3), where σ₅ is the SD of 5-minute log returns over the 24 bars (120 min) ending at L.
* Require bars at L, L−5, L−10 and L−15, and ≥ 20 of the 24 bars.

Signal (±0.80), execution and pass criteria are unchanged, with the fill minimum scaled to the shorter sample: **≥ 100 fills**. This is a weaker test than Test 1 (one month, coarser bars), and it will be reported as such.

## Result — Test 1b (17 Dec 2026): FAIL
* **Data:** Yahoo ES=F 5-minute bars, 18 Oct – 17 Nov (independent of the discovery sample). 1,881 WXBTC15M windows have x.
* **Diagnostic:** r(x, residual at s = 300) = **−0.059 (t = −2.56)**. The sign replicates at about half the discovery size.
* **Rule (±0.80, Protocol 9 replay, weeks 12 Oct – 30 Nov):**
  * 893 signals, 325 refused at entry, 147 fills, 53 won;
  * **−$1.01/wk base, −$2.76/wk +1¢, −$3.25/wk at 10 s**;
  * t(+1¢) −0.96, p 0.81, ex-best-5 −$3.81.
* **Verdict:** the ES–BTC mispricing link looks real but small. Fading it at World's asks buys the cheap side and does not cover costs. No forward tracker is built. Test 1 (Dukascopy, Jun–Nov) was not run because the source blocked every request.
