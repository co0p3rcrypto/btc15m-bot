> For the complete documentation index, see [llms.txt](https://docs.vestmarkets.com/llms.txt). Markdown versions of documentation pages are available by appending `.md` to page URLs; this page is available as [Markdown](https://docs.vestmarkets.com/platform/perpetual-contract-specifications.md). Agents can also search and read this documentation through its [MCP server](https://docs.vestmarkets.com/~gitbook/mcp).

# Perpetual Contract Specifications

### What Are Perpetual Contracts?

Perpetual contracts are derivatives that never expire. Funding payments are made hourly to help converge the contract's price to the underlying asset's Index price.

For help sizing index positions, see [Cross Margin & Leverage](https://docs.vestmarkets.com/trading/cross-margin-and-leverage.md).

### Specifications

<table><thead><tr><th width="239.55548095703125"></th><th></th></tr></thead><tbody><tr><td><strong>Settlement</strong></td><td>USDC-margined, linear 1:1 contracts</td></tr><tr><td><strong>Position Limits</strong></td><td>No position or order size limits</td></tr><tr><td><strong>Margin Requirements</strong></td><td>Market-specific</td></tr><tr><td><strong>Maintenance Margin</strong></td><td>Half of the initial margin requirement</td></tr></tbody></table>

### Mark Price

Mark Price is used for liquidation. Mid Price is used for unrealized PnL and account balances.

### Index Price

The real-time market price of the underlying asset.

During market hours, Vest derives the index price from prices aggregated from multiple trading venues and institutions.

{% hint style="info" %}
Both the Mark Price and Index Price are constrained by threshold bands to safeguard against manipulation and prevent erratic price movements during periods of extreme market volatility.
{% endhint %}

### Basis Limits

Basis limits restrict how far a perpetual contract’s trading price can deviate from its Index Price. They function similarly to limit-up and limit-down rules, with upper and lower price boundaries defined relative to the Index Price.

The **basis** is the difference between the perpetual contract price and the Index Price, expressed in basis points:

{% code collapsedlinecount="10" %}

```
Basis (bps) = ((Perpetual Price − Index Price) / Index Price) × 10,000
```

{% endcode %}

A positive basis means the perpetual is trading above the Index Price; a negative basis means it is trading below.

Each market has a specified basis limit. Trades cannot execute above the upper boundary or below the lower boundary. Trading within the permitted band can continue.

Basis limits help prevent excessive price dislocations during volatile or low-liquidity conditions.

**Current Basis Limits**

Basis limits currently apply to the following market:

| Market        | Limits           |
| ------------- | ---------------- |
| NAS100-PERP   | ±25 bps (±0.25%) |
| SP500-PERP    | ±25 bps (±0.25%) |
| RUS2000-PERP  | ±25 bps (±0.25%) |
| DJ30-PERP     | ±25 bps (±0.25%) |
| GOLD-PERP     | ±50 bps (±0.50%) |
| WTI-PERP      | ±50 bps (±0.50%) |
| BTC-PERP      | ±50 bps (±0.50%) |
| ETH-PERP      | ±50 bps (±0.50%) |
| NVDA-USD-PERP | ±100 bps (±1.0%) |

### Stock Splits

When a stock undergoes a split, its perpetual market is wound down before the split takes effect and reopens afterward at the post-split price. Open positions are not carried through a split.

1. **Reduce-only at 3:55 PM ET** on the trading day before the split takes effect, 5 minutes before the end of regular trading hours. On early-close days this is 12:55 PM ET. In reduce-only mode you can close or reduce a position, but cannot open a new one or add to an existing one.
2. **Remaining positions are closed.** Any position still open after the reduce-only period is closed by the exchange.
3. **The market stays paused** until the split has been processed.
4. **Trading resumes at market open on the next trading day**, using the post-split reference price.

To choose your own exit price, close or reduce your position before the market is paused.
