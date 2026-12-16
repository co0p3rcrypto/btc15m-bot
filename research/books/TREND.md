# Pre-registration 11 • two different momentum ideas • 16 December 2026

The supplied post has no order log, balance or complete parameters. Its bot cannot be reproduced from the description. The linked [repository at 6f8df97](https://github.com/preceptress/btc-15-minute-prediction-model/tree/6f8df979cc4fb59490bf790649f3c565ffafe24a) describes a separate Kalshi signal. No external code will be run. Thresholds below are frozen before this test. All data periods have already been used for other research.

## Pullback reconstruction

Use public Binance USD-M one-minute perpetual OHLCV with quote volume from 1 May through 14 December 2026. Start scoring 15 June 08:30 UTC after warmup. Build UTC bars aligned on exact multiples of the duration. Use only bars already closed. Evaluate at every 5-minute close.

* Trend. The 20 EMA is above the 50 EMA on both 1 h and 4 h, with 14-period Wilder ADX ≥ 20 on both, for long. Reverse the EMA comparison for short.
* Pullback. The last closed 15 m candle touches or crosses the 20 EMA (low for long, high for short), and closes back on the trend side within 1 ATR(14) of it. RSI(14) is 40–60. Close on trend side of UTC session VWAP. Volume at least 1.2 × mean of preceding 20 bars.
* Trigger. A completed 5 m body in the trend direction, size ≥ 40% of its range, with a close beyond the prior 5 m close in that direction. Reject stale/missing data and 15 m ATR below 0.05% or above 2% of price.
* Primary test uses all of these conditions. Two fixed comparisons drop the volume and VWAP conditions together, then keep only trend, volatility gate and trigger. For the original venue diagnostic the comparisons cannot substitute for the primary.

Run a separate, hypothetical return diagnostic across the seven pairs in listed order (BTC, ETH, SOL, BNB, XRP, LINK, AVAX vs USDT). Normalise to $1 gross per position without leverage. Some sizes are below venue minima. Enter one full minute after the 5 m bar has closed at the next available scheduled open, no intrabar fill at the signal close. Maximum three concurrent, one per symbol, no averaging. Start at $23.50. Require 1.5 × ATR stop risk including costs ≤ 0.5% of equity, pause for the rest of the UTC day on a 2% fall from day-start equity. Include a $5 gross daily cap with pending positions. At 1R take half, then trail the rest by 1R from the best completed 1 m high/low, initially breakeven. Cap at 2R or 4 h. A stop wins ambiguous ordering, gaps through stops use the worse open. Assume 6 bp costs plus 2 bp spread/slippage per side, use published funding and mark for every print while open. Stress by an extra 2 bp each side. Close by each period's end. Compare with zero friction separately. Do not translate this exercise into larger positions.

For WXBTC15M, evaluate the BTC signals only at a new window or 5 m into one. Observe the book at seconds 5 and 305 respectively. Use protocol 9 repricing and hold to settlement. A binary contract cannot inherit the return path, stops, risk percentage or partial exits of a perpetual.

## GitHub momentum reconstruction

Use Coinbase one-minute BTC/USD closes, only completed bars. Evaluate at each closed minute 3–9 plus 5 seconds in WXBTC15M. Use World's published strike, a 12 bp absolute log move, aligned three-minute momentum, 60 prior one-minute log returns with sample standard deviation floored at 3.5 bp and normal probability with remaining time. Clip probability to [0.001, 0.999]. Require ask ≥ 20¢, side spread ≤ 5¢, probability ≥ worst share price × 1.01 + 3 points, and fewer than eight of the last ten accepted positions on that side (only after ten). No Coinbase fallback. Use the World price cap, size, latency and remaining-time gate. This is a World adaptation. No Kalshi orders or Kalshi fee assumption.

## Decision

Use protocol 9 account and scoring on the four World variants. Compare all as specified in both chronological halves for the user. Eligibility requires the design screen and every validation gate from protocol 9. Across the six possible earlier finalists and these four comparisons use weekly exact sign-flip p ≤ 0.005 on the later stressed results for any paper recommendation. Report the continuous-market comparison separately. It cannot qualify a World strategy.
