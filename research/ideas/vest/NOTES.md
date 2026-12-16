# Vest perps: read-only evaluation (2026-12-17)

## 0. The question's premise is out of date
The old pool model (trade.vestmarkets.com, where the "Vest LP" took the other side of every trade and a one-sided risk premium set prices) was **shut down on 2026-12-01 to 12-14**. LP positions were closed out at market. Source: https://docs.vestmarkets.com/platform/exchange-notices (12/1/2026 notice).
The new platform (next.vestmarkets.com) is a **central limit order book**: price-time priority, 0 bp maker fee, taker fee by market. Sources: https://docs.vestmarkets.com/trading/order-types and https://docs.vestmarkets.com/trading/markets.
Public `/v3/exchangeInfo` now returns `exchange: {lp: "0", insurance: "0"}`.
The Exchange ToS §6C says Vest or its affiliates may act as market maker or principal and take the other side of user trades.

## 1. Access (NZ)
- **NZ is not restricted.** The Exchange ToS (Vest Exchange Inc., Panama; last updated Oct 6 2026; served at https://next.vestmarkets.com/terms-of-service, text in `sources/exchange_tos.txt`) lists these Prohibited Jurisdictions: Cuba, North Korea, Iran, Russia, Syria, UK, US (including its territories).
  - The app FAQ (https://next.vestmarkets.com/faq) gives the same list for Primary (exchange) accounts.
  - The Vest Capital list is different: Cuba, North Korea, Iran, Iraq, Russia, Somalia, Syria, Philippines.
  - The client IP geo-block set is `US, CU, IR, KP, RU, VE, MM` plus occupied Ukrainian regions. `/api/geo` resolved this machine to NZ, which is not blocked.
  - Using a VPN to get around the restrictions is prohibited.
- **KYC** (FAQ): not required to start. Required for $100k funded accounts and "some higher account limits". Vest "may ask for verification at any time" (Sumsub is used).
- **Vest Capital accounts are SIMULATED** (Prop ToS, Dec 14 2026: "All Accounts, including Instant Funded Accounts, are simulated"). They also have **no API trading**. Only the Primary (real-USDC) account matters for a strategy.
- **Withdrawals:** every Primary withdrawal has a 24 h processing period, with a rolling $50k/24 h threshold (FAQ).

## 2. API
- **Public market data works without a key, but has no documentation.** The old `/vest-api` docs path now redirects to the docs home.
  - REST at `https://api-gateway.hz.vestmarkets.com`: `/v3/exchangeInfo`, `/v3/ticker/latest`, `/v3/ticker/24hr`, `/v3/oi`, `/v3/trades?symbol=`, `/v2/klines?symbol=&interval=`.
  - WS at `wss://ws.hz.vestmarkets.com/ws?version=1.0&xwebsocketserver=restserver0`: `SUBSCRIBE` to `<SYM>@depth`, `@ticker` (carries `oneHrFundingRate`, `cumFunding`, mark, index), `@trades_batch`, `@kline`.
  - Rate limits: not documented.
- **No public funding history.** `/v3/history/funding` returns 401 "Missing authentication token".
- **Authenticated trading API:** exists, but terms and docs are not public.
  - The markets page says "the same maker and taker rates apply to API transactions".
  - Wallet sign-in creates "a randomly generated signing key and an API key".
  - The ToS says Vest "may require an Institutional User to execute a separate institutional addendum... to access certain features (including APIs)".
  - **Not documented → ask Vest before building anything.**

## 3. Fees, funding, markets
- **Fees:** maker 0 bp. Taker 1 bp on crypto and stocks, 0.25 bp on index/commodity, 0.15 bp on FX.
- **Funding** (https://docs.vestmarkets.com/trading/funding-mechanism) is settled hourly: `[P + clamp(I−P, ±I)]/H`.
  - Crypto: I = 10.95 %/yr, H = 24 h. This is the same baseline as HL and Binance (0.00125 %/h).
  - P is Vest's own book impact price versus Vest's index.
  - `cumFunding` moved by one hourly settlement during the sample, consistent with the displayed rate.
- **Markets: 58.** 47 stocks/ETFs/indices, 7 FX, 4 crypto (BTC, ETH, SOL, HYPE), plus commodities (GC, SI, HG, PL, CL, BZ, NG).
  - Basis limits: ±50 bp on BTC/ETH.
- **Flow mix (24 h):** live (real money) $1.55B vs simulated funded $28.4B and eval $34.2B. NDX makes up $1.30B of the live volume.
  - BTC live: $199M. ETH live: $13M.
  - Open interest: ETH ≈ 692 long / 1017 short; BTC ≈ 308 / 320.

## 4. Funding comparison
**Reference: HL vs Binance, 90 days** (`funding_stats_out.txt`)

| | HL mean | Binance mean | HL−BN | daily-sign flips |
|---|---|---|---|---|
| BTC | 8.0 %/yr | 4.8 %/yr | +3.2 %/yr | 23/89 |
| ETH | 6.8 | 3.7 | +3.0 | 24/89 |
| SOL | 5.2 | 3.5 | +1.7 | 31/89 |
| HYPE | 10.2 | 6.9 | +3.3 | 33/90 |

Weekly means range from about −4 to +13 %/yr. This carry is not worth it after about 12 bp of round-trip cost plus capital.

**Vest, live snapshot only** (35 min, 2026-12-17; one hourly settlement observed). Annualised:

| | Vest | HL | Binance | long Vest / short HL | long Vest / short BN |
|---|---|---|---|---|---|
| BTC | −12.2 % | +10.95 % | +8.4 % | **+23 %** | +21 % |
| ETH | −27.3 % | +10.95 % | +0.7 % | **+38 %** | +28 % |
| SOL | −12.9 % | +10.95 % | +7.9 % | +24 % | +21 % |
| HYPE | +7.5 % | +10.95 % | ~+11 % | −3.5 % | — |

- **Cause:** Vest's book sits 5–10 bp below its own index (BTC mark−index median −6.4 bp, ETH −9.9 bp). The book tracks Binance (USDT) prices, while the index sits at the HL/USD level.
- **Costs** (taker both legs, $10k, round trip): BTC ≈ 12.4 bp, ETH ≈ 13.1 bp. With an HL maker hedge, about 6–7 bp.
  - Breakeven hold: ~2.0 days for BTC, ~1.3 days for ETH, if the rate holds.
- **Capital:** at 3x per leg, capital ≈ 0.67 × notional.
  - ETH at 38 %/yr ≈ 57 %/yr on capital, minus about 4–5 % USDC opportunity cost. **This is valid only if the rate persists.**
  - Capacity: ETH OI is about $2.3M and $50k impact costs 1.2 bp. Realistically $50–100k notional, which is about $20–38k/yr gross at 38 %.
- **Persistence: UNKNOWN.** There is no public history, and the new infrastructure is 3 days old. The premium comes from Vest's own market-making quotes, which Vest can change at any time.
- To measure it, run `node funding_logger.mjs 336`: two weeks, 3 requests every 5 min.

## 5. Quote lag (35 min, 1 s snapshots, 2,098 s, WS streams)
- **Vest book:** BTC spread 1.14 bp, ETH 1.40, SOL 5.95, HYPE 1.74. $50k impact half-spread: 0.7 / 1.2 / 3.5 / 1.6 bp.
- **Vest follows Binance with about 1 s lag:** corr(Vest ret_t, BN ret_t−1) = 0.28–0.32. HL's bbo arrives about 1 s after Vest from here.
- **Deviation from the median basis vs Binance:** p95 1.7–5.7 bp, p99 2.6–7.1 bp. Seconds where it exceeded the full cost of both legs: 14 (BTC), 1 (ETH), 0 (SOL), 2 (HYPE) out of 2,098.
- **Vest-only lag trade:** enter on a Binance 1 s move of ≥2/4/6 bp, cross Vest, exit after 1–3 s. **Negative in every bucket:** BTC −0.5 to −2.8 bp per trade, ETH −1.7 to −2.8, SOL −8 to −12, HYPE −2 to −4.5. Win rates are 0–28 %.
- The ToS also prohibits "exploiting known or unknown vulnerabilities in oracle mechanisms or data sources".
- Crossing Vest against HL looks positive in 46–57 % of seconds for BTC and HYPE. That is the **static** USDT/USDC-level basis, not lag, and it is the same thing that drives the funding gap.

## 6. Verdict
- **Lag/latency arb:** no.
- **Funding carry** (long Vest / short HL on BTC/ETH/SOL): the only candidate. It is unproven and would need:
  - 2 weeks of logging showing the gap persists;
  - written confirmation from Vest about API access and terms for automated trading;
  - funded accounts on Vest and on HL (or Binance);
  - about $35–70k of USDC for $50–100k notional;
  - an executor with leg-balance and liquidation monitoring.
- **Counterparty risk is high.** The platform is new (migrated 12/14). Insurance and LP show 0. There have been 3 incidents in 2026, including a rollback after incorrect market-making prices. Withdrawals have a 24 h hold.
