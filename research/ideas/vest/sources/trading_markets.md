> For the complete documentation index, see [llms.txt](https://docs.vestmarkets.com/llms.txt). Markdown versions of documentation pages are available by appending `.md` to page URLs; this page is available as [Markdown](https://docs.vestmarkets.com/trading/markets.md). Agents can also search and read this documentation through its [MCP server](https://docs.vestmarkets.com/~gitbook/mcp).

# Markets

Vest offers perpetual contracts across indices, equities, crypto, commodities, and forex. Hundreds of markets, all traded under the same unified execution model.

***

### Asset Classes

Every market on Vest trades on cross margin with USDC as collateral, settles instantly, and uses mark price for liquidations. What differs by asset class is the underlying being tracked and the trading schedule.

<table data-view="cards"><thead><tr><th></th><th></th></tr></thead><tbody><tr><td><h4><strong>Indices</strong></h4></td><td>Major indices as perpetual contracts. Trade broad U.S. equity market moves with SP500-PERP and NAS100-PERP.</td></tr><tr><td><h4><strong>Stocks</strong></h4></td><td>Hundreds of U.S.-listed stocks. Trade the same tickers you'd find on traditional exchanges without holding the underlying.</td></tr><tr><td><h4><strong>Crypto</strong></h4></td><td>Major tokens and altcoins. BTC, ETH, and a growing list of pairs.</td></tr><tr><td><h4><strong>Commodities</strong></h4></td><td>Metals, energy, and agricultural commodities as perpetuals. Gold, silver, oil, and more.</td></tr><tr><td><h4>Forex</h4></td><td>Major and minor currency pairs.</td></tr></tbody></table>

***

### Trading Hours

Markets follow schedules tied to their underlying.

| Asset Class           | Schedule                                                                                                                         |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Crypto**            | Trades continuously, including through weekends                                                                                  |
| **Single stocks**     | Regular, Pre-Market, Extended, and Overnight sessions Monday–Friday. Locked from Friday 8:00 PM ET to Sunday 8:00 PM ET          |
| **Index & Commodity** | Indices and commodities remain tradable through 5:00–6:00 PM ET maintenance. Locked from Friday 5:00 PM ET to Sunday 6:00 PM ET. |
| **FX**                | Regular Hours Monday–Friday. Locked over the weekend.                                                                            |

{% hint style="info" %}
Holiday hours. Some markets close early or skip a session on US market holidays. Modified schedules are posted in [Exchange Notices](https://docs.vestmarkets.com/platform/exchange-notices.md).
{% endhint %}

{% hint style="warning" %}
Positions held into a weekend lock **remain open**. They cannot be adjusted, added to, or closed until the market resumes.
{% endhint %}

***

### Leverage

Leverage is set per market and displayed on each market’s page. See [Cross Margin & Leverage](https://docs.vestmarkets.com/trading/cross-margin-and-leverage.md) for the full table of Primary and Funded Account caps.

* **Primary Accounts** — up to **100x**, market-dependent
* **Funded Accounts** — up to **100x**, market-dependent

Higher exposure relative to account equity magnifies gains and losses relative to that equity. Changing leverage alone does not change dollar PnL for an unchanged position size. See Cross Margin & Leverage for details.

***

### Fees

Maker fees are always 0 bps (0%) across all markets and trading sessions. Taker fees vary by market.

Index and commodity markets carry a flat taker fee of 0.0025% (0.25 bps), in every session.

FX markets carry a flat taker fee of 0.0015% (0.15 bps), in every session.

A flat taker fee of 0.01% (1 bp) applies across all other markets, in every session. The same maker and taker rates apply to API transactions.

***

### Finding Markets

Use the Markets tab in the platform to browse the full list, search by ticker or name, or filter by asset class. Add markets to your **Watchlist** for quick access from the trading view.

To browse live, visit [next.vestmarkets.com/markets](https://next.vestmarkets.com/markets).

***

### Restrictions on Funded Accounts

{% hint style="warning" %}
**Vest Capital restrictions:** API trading is not available on any Funded Account. All listed markets trade normally.
{% endhint %}
