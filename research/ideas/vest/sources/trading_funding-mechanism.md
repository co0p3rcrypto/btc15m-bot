> For the complete documentation index, see [llms.txt](https://docs.vestmarkets.com/llms.txt). Markdown versions of documentation pages are available by appending `.md` to page URLs; this page is available as [Markdown](https://docs.vestmarkets.com/trading/funding-mechanism.md). Agents can also search and read this documentation through its [MCP server](https://docs.vestmarkets.com/~gitbook/mcp).

# Funding

{% hint style="info" %}
**Funding is paid between holders of long and short positions and is not an exchange fee.**
{% endhint %}

Funding helps keep the perpetual’s price close to the underlying asset’s index price.

* When funding is **positive**, longs pay shorts.
* When funding is **negative**, shorts pay longs.

Positive funding makes longs more expensive to hold and rewards shorts, encouraging selling that can bring an overpriced perpetual closer to its index price. Negative funding creates the opposite incentive, encouraging buying when the perpetual trades at a discount.

Funding is calculated throughout the hour and **settled hourly**. It combines a market-specific base interest rate with a premium that reflects demand for long or short exposure.

For markets with a nonzero base interest rate, base interest can continue during weekends and trading locks while the market remains listed. When a market’s base interest rate is **0%**, its funding comes entirely from the premium component.

## Funding Rate Formula

The hourly rate is calculated as:

{% code collapsedlinecount="10" %}

```
I = Annual interest rate × H / (365 × 24)

Hourly funding rate = [P + clamp(I - P, -K × I, +K × I)] / H
```

{% endcode %}

Where:

* **P** is the average premium index over the preceding hour.
* **H** is the normalization interval in hours.
* **I** is the interest rate for that normalization interval.
* **K** is the clamp multiplier, set to **1 for all markets**.
* **clamp** limits the adjustment to the range between `-K × I` and `+K × I`.

| Market type                                                                      | Annual interest rate | Normalization interval (H) |
| -------------------------------------------------------------------------------- | -------------------- | -------------------------- |
| Crypto                                                                           | 10.95%               | 24 hours                   |
| Equity indices (NAS100-PERP, SP500-PERP, RUS2000-PERP, DJ30-PERP)                | 0%                   | 48 hours                   |
| Other markets with 0% base interest, including eligible FX and commodity markets | 0%                   | 120 hours                  |
| All other markets                                                                | 5%                   | 120 hours                  |

Index-linked stocks and ETFs follow the rate for their own market. Tracking an index does not give them that index’s funding rate.

The normalization interval scales the calculation; payments are still settled hourly. The clamp limits the adjustment, not the final funding rate.

When the base interest rate is 0%, `I = 0`, so the clamp adjustment is zero and the formula simplifies to:

{% code collapsedlinecount="10" %}

```
Hourly funding rate = P / H
```

{% endcode %}

## Example Calculation

Assume a **$1.25 million NAS100-PERP position**, valued at the index price, with an average premium index of **0.12%**. NAS100-PERP uses a **0% annual interest rate** and a **48-hour normalization interval**.

{% code collapsedlinecount="10" %}

```
Interval interest = 0%
Clamp size = 1 × 0% = 0%
Clamped adjustment = 0%

Hourly funding rate = 0.12% / 48
                    = 0.0025%
```

{% endcode %}

The funding payment uses position notional at the **index price**, not the mark price:

{% code collapsedlinecount="10" %}

```
Hourly payment = Position notional × Hourly funding rate
               = $1,250,000 × 0.000025
               = $31.25
```

{% endcode %}

A long position pays **$31.25** for that hour; a short position of the same size receives **$31.25**. The $1.25 million is position notional, not margin deposited. Changing leverage without changing the position size does not change the funding payment.

## Example Calculation with a Clamp

Assume a **$1 million BTC position**, valued at the index price, with an average premium index of **0.12%**. Crypto uses a **10.95% annual interest rate**, a **24-hour normalization interval**, and **K = 1**.

{% code collapsedlinecount="10" %}

```
Interval interest = 10.95% × 24 / 8,760 = 0.03%
Clamp size = 1 × 0.03% = 0.03%

Unclamped adjustment = 0.03% - 0.12% = -0.09%
Clamped adjustment = clamp(-0.09%, -0.03%, +0.03%)
                   = -0.03%

Hourly funding rate = (0.12% - 0.03%) / 24
                    = 0.00375%

Hourly payment = $1,000,000 × 0.0000375
               = $37.50
```

{% endcode %}

The clamp limits the adjustment from `-0.09%` to `-0.03%`; it does not cap the final funding rate. A long position pays **$37.50** for that hour, and a short position of the same size receives **$37.50**.

## Premium Index

The premium index compares simulated buy and sell execution prices with the index price:

{% code collapsedlinecount="10" %}

```
Premium index =
  [max(Buy impact price - Index price, 0)
   - max(Index price - Sell impact price, 0)]
  / Index price
```

{% endcode %}

Impact prices are the average execution prices for a simulated order sized at `$100 / market initial margin ratio`. Both buy and sell orders must be fully fillable for a sample to count.
