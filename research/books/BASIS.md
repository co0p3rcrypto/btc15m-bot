# Pre-registration 23 • Chainlink–Binance basis shift • 16 December 2026

Frozen before computing any signal or payoff. Inspected beforehand, without outcomes: the strike equals the Chainlink 60 s mean before the open. Measured against Binance it gives a basis of about −8.7 bp, with a spread of 4.9 bp and changes of about 2.1 bp over two hours. The second half of the World sample is a chronological validation set, not an independent experiment.

## Idea

World settles on Chainlink BTC/USD. A market maker that converts Binance BTC/USDT with a slow average basis misprices windows where the current basis has shifted. Each new strike reveals the current basis at the open.

## Rules

* b(t) = ln K_t − ln(mean Binance 1 s close over [t − 60, t)), known at the open of window t.
* b̄(t) = median of b over the previous 8 windows.
* Δ(t) = b(t) − b̄(t).
* At second s = 120: z = Δ / (σ1m · sqrt(13)), where σ1m is the realised volatility of Binance 1-minute returns over the 30 minutes before the open.
* Buy YES if z ≥ c, NO if z ≤ −c. Variants: c ∈ {0.10, 0.20}.
* Protocol 9 economics, split and gates unchanged:
  * $1 plus 1¢, 15–70¢ band, 5 s fill, +1¢ and 10 s stress, 3% drift rejection, $5 cap.
  * Design screen: ≥ 60 fills, positive base and +1¢, ex-best-5 > 0.
  * Later: +1¢ and 10 s positive, t > 2.4, p ≤ 0.05/3, ex-best-5 > 0, no exhaustion. Family p ≤ 0.05/25.
