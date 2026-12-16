# Pre-registration 19 • scheduled volatility ("opening bell") • 16 December 2026

Frozen before computing any World price, signal or payoff for these windows. Inspected beforehand, using Binance only: the median ratio of realised 1-minute volatility inside a WXBTC15M window to the preceding 30 minutes, by weekday UTC slot, in the design period. The window opening at the US cash open (13:30 UTC in summer) is the clear outlier at 1.94×. Next is 00:00 UTC at 1.29×. The outcome history has informed earlier searches. The second half is a chronological validation set, not an independent experiment.

## Idea

If World's market maker widens its distribution using recent volatility only, it is overconfident in windows where volatility predictably jumps. In those windows, the side priced below 50¢ (the underdog) should be underpriced.

## Rules

* **US-open window:** the WXBTC15M window starting 09:30 America/New_York on NYSE trading days. Excluded holidays: 19 Jun, 3 Jul, 7 Sep and 26 Nov 2026.
* **Underdog at fixed seconds (3 variants):**
  * At decision second s ∈ {60, 120, 240}, take the side whose displayed ask is lower.
  * Buy it if its worst price (ask + 0.5¢)/0.97 lies within 15–45¢.
  * One attempt per window.
* **Seasonal fair value (2 variants):**
  * Slot ratio r = median, over the previous 20 days of the same class (weekday or weekend), of the same slot's window realised volatility divided by its trailing 30-minute realised volatility. Uses Binance 1-minute closes only, from windows already closed.
  * Eligible windows are any whose slot has r ≥ 1.3.
  * Width w = (trailing 30-minute per-minute realised volatility) × r × sqrt(minutes to effective end), with effective end 40 s before close.
  * Fair YES = Φ(ln(S_now/S_open)/w), where S_open is the Binance 60 s mean before the open. This mirrors the strike construction, so the Chainlink–Binance basis cancels.
  * At s ∈ {120, 300}, buy the side with fair − (worst + 1¢) ≥ 5¢.
* **Economics, gates and split:** unchanged from [protocol 9](PROTOCOL.md).
  * $1 plus 1¢, 15–70¢ band, 5 s fill (10 s and +1¢ stress), 3% drift rejection, depth ≥ $1.
  * $23.50 start, $5 daily gross cap with reservations.
  * Design screen: ≥ 60 fills, positive base and +1¢ means, positive ex-best-5. At most three finalists, ranked by +1¢ t.
  * Later pass: ≥ 60 fills, positive +1¢ and 10 s means, +1¢ t > 2.4, ex-best-5 > 0, no exhaustion, sign-flip p ≤ 0.05/3. Family recommendation: p ≤ 0.05/25.
* The US-open variants have about 62 windows per half, so meeting the 60-fill gate is a risk accepted in advance. No windows will be added after seeing results.
