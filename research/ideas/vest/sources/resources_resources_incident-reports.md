> For the complete documentation index, see [llms.txt](https://docs.vestmarkets.com/llms.txt). Markdown versions of documentation pages are available by appending `.md` to page URLs; this page is available as [Markdown](https://docs.vestmarkets.com/resources/resources/incident-reports.md). Agents can also search and read this documentation through its [MCP server](https://docs.vestmarkets.com/~gitbook/mcp).

# Incident Reports

{% hint style="info" %}
All Incidents below were related to **trade.vestmarkets.com**. This was the prior version of Vest Markets that has now merged to **next.vestmarkets.com**.
{% endhint %}

### June 30, 2026

#### Summary

On June 30, 2026, around the equities market open at 9:30 ET, a pricing issue in the EWY market produced dislocated fill prices for a subset of trades executed during the incident window.

#### Impact

The anomalous pricing generated erroneous PnL for approximately 20 accounts that traded EWY while the issue was active. Affected PnL has since been adjusted.

#### Resolution

The root cause was identified and patched, and normal trading resumed shortly after. PnL for affected accounts was corrected.

***

### June 8, 2026

#### Summary

During the Sunday overnight trading session, a pricing issue was identified affecting select markets, with the most significant impact observed in the SP500-PERP market. The execution of large buy and sell orders triggered abnormal price fluctuations inconsistent with prevailing market conditions.

#### Impact

The issue was limited to a subset of markets. In affected markets, large order execution caused outsized price movements that, in some cases, triggered user liquidations as a result of the anomalous pricing.

#### Resolution

The root cause has been identified and a patch has been deployed. Pricing is operating normally as of the time of this report.

#### Affected Users

All accounts liquidated as a direct result of price movements caused by this bug have been compensated for the associated liquidation cost.

We sincerely apologize for the disruption and any losses incurred. If you have questions or believe your account was impacted, please contact our support team at <support@vestmarkets.com>.

***

### April 15, 2026

#### Summary

On April 15, 2026, Vest Markets experienced a brief but critical platform incident affecting a subset of trading accounts. A pricing issue caused certain asset prices to display incorrectly, resulting in erroneous liquidations and temporary account balance discrepancies for approximately 10% of active accounts.

Our team detected the issue within minutes, immediately halted trading, and executed a full platform rollback to a clean snapshot taken prior to the incident. The platform was fully restored and all affected accounts are being reviewed and reinstated to their correct pre-incident state.

#### Timeline

| Time (UTC) | Event                                                       |
| ---------- | ----------------------------------------------------------- |
| 14:30      | Last clean-state snapshot taken                             |
| 15:03      | Pricing issue triggered, affecting certain asset prices     |
| 15:06      | Issue detected — trading halted across all matching engines |
| 15:20      | Rollback strategy agreed upon using 14:30 UTC snapshot      |
| 15:25      | Rollback approved and initiated                             |
| 16:30      | Conducted sanity checks to ensure system stability          |
| 22:00      | Full platform restoration confirmed                         |

#### Impact

* A small subset of accounts (\~10% of total) experienced incorrect asset prices
* Approximately 90 orders were erroneously liquidated as a result
* Account balances were temporarily distorted for affected users
* No user funds were permanently lost — all affected accounts will be fully reinstated

#### Root Cause

The incident was caused by a configuration update to market-making parameters that resulted in certain asset prices becoming incorrect. A secondary contributing factor was a deployment synchronization issue between two platform components, which compounded the impact.

#### Resolution

Our engineering team immediately disabled trading and all matching engines upon detecting the issue. The platform was rolled back to a verified clean snapshot from 14:30 UTC. All affected accounts are being manually reviewed and reinstated to their pre-incident state.

#### Affected Users

If your account was affected by this incident, our team will reach out to you directly within the next few days. All erroneous liquidations will be reversed and all losses resulting from this incident will be fully compensated.

If you have questions or believe your account was impacted, please contact our support team at <support@vestmarkets.com>.
