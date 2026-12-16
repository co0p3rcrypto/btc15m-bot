> For the complete documentation index, see [llms.txt](https://docs.vestmarkets.com/llms.txt). Markdown versions of documentation pages are available by appending `.md` to page URLs; this page is available as [Markdown](https://docs.vestmarkets.com/trading/order-types.md). Agents can also search and read this documentation through its [MCP server](https://docs.vestmarkets.com/~gitbook/mcp).

# Order Types

Vest supports three order types, **Market, Limit, and Scale,** with additional options like **Reduce Only, Take Profit, and Stop Loss.** All order types are available across every market and on both Primary Accounts and Funded Accounts.

![](https://2341405424-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2Fmtyq3TiRkCLBw4GxPfDX%2Fuploads%2F0oF85fkOnL4Wd6O5z7pJ%2Fimage.png?alt=media\&token=128aa9cf-b572-4c79-af7c-1074c5c86cd3)

***

### Order Types

#### Market

Executes immediately at the best available price on the order book.

Use market orders when speed matters more than price precision. For example, when reacting to news or closing a position quickly.

#### Limit

Executes at your specified price or better. Execution is not guaranteed; the Time in Force determines whether an unfilled order rests or cancels.

Use limit orders when price certainty matters more than execution speed. Limit orders rest on the order book (subject to your Time in Force setting), or execute immediately if marketable.

#### Scale

Distributes a large order across a price range by placing multiple limit orders at graduated prices between a start price and an end price.

Scale orders reduce market impact for larger sizes and can improve average fill price when building or unwinding positions gradually. Configure the start price, end price, and number of orders to distribute across the range.

***

### Time in Force (TIF)

Market orders offer IOC or FOK and default to IOC. Limit and Scale orders offer GTC, IOC, FOK or ALO and default to GTC. IOC fills available size immediately and cancels the remainder. FOK fills the entire order immediately or cancels it without a partial fill. ALO is the post-only option.

| TIF                       | Description                                                      | When to use                              |
| ------------------------- | ---------------------------------------------------------------- | ---------------------------------------- |
| **GTC** (Good Til Cancel) | Rests on the order book until filled or manually cancelled.      | Passive orders you want to leave working |
| **FOK** (Fill or Kill)    | Fills in full immediately, or cancels entirely. Nothing partial. | Size that must fill in full to be useful |

Limit and Scale orders default to **GTC**.

***

### Order Options

Available modifiers depend on the order type. The entry TP/SL controls appear on Market and Limit forms, not on the Scale form.

#### Reduce Only

Prevents the order from opening a new position in the opposite direction. If the order wouldn't reduce (or close) an existing position, it's rejected before submission.

Use Reduce Only when trimming or closing a position and you want to guarantee you don't accidentally flip your side by over-executing.

#### Take Profit (TP) & Stop Loss (SL)

Orders that activate at a specified trigger price. The trigger is not a guaranteed fill price: market execution can slip, while a limit order may remain unfilled. Trading locks can prevent execution.

* **Take Profit** — closes the position at a specified profit level
* **Stop Loss** — closes the position at a specified loss level

Each can be set as either a **limit** or a **market** order, by your choice. Both can be attached at the time of order entry via the TP/SL toggle on Market and Limit order forms, or added to an open position later from the Portfolio.

***

### Order Execution

Orders match against the resting order book at the best available price. Key mechanics:

* **Price-time priority** — best prices fill first; ties are broken by time of submission
* **Partial fills** — GTC orders may fill partially and leave the remainder resting; IOC fills available size and cancels the remainder. FOK is all-or-none and does not permit partial execution.

Fees are calculated per fill and vary by market.

***

### Fail Price

The order form displays a **Fail Price** for Funded Account risk limits. On Primary Accounts, the corresponding risk label is Liq. Price (Mark), the estimated liquidation price.

Use Fail Price to check downside risk before submitting. If either side's Fail Price is uncomfortably close to the current market, adjust size or leverage before placing the order.
