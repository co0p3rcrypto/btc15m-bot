# Pre-registration 14 • can a short repricing pay for two transactions?

Fixed 16 December 2026 before forecasting any future chart changes. The previous forecasts predicted settlement. These predict **changes in the displayed price** and use a sale before expiry. Selling an existing position is a reduction of risk, never a second entry. This remains offline and cannot authorize a sale.

## Prediction

Use the protocol 9 split and a four-week initial warmup. Train at each week boundary on the previous four complete weeks of BTC15 history, never on the current week. A decision every 10 s from second 60 to 500 uses only completed seconds. Forecast the difference between the current World chart and the chart 30 or 90 seconds later. Require the exact target for training. Do not consult the presence of a future target for inference. One model per horizon. Features are elapsed time, contemporaneous chart level and changes, short persistence and range, BTC log displacement from the 60 s pre-open mean, multi-horizon lagged spot changes, realized volatility, signed Binance taker flow, normal-price discrepancies, and UTC seasonality. Require the current chart. Prior missing chart observations remain missing.

Use scikit-learn Histogram Gradient Boosting with squared error, 60 iterations, learning rate 0.08, 15 leaves, minimum 400 observations per leaf, L2 penalty 10, no early stopping or shuffled validation, fixed random state 64. Report a comparison with the zero-change prediction by week. Forecasts do not demonstrate a fill.

## Decision and execution

At an eligible synchronized historical book, compute projected side price = current chart side plus its predicted change, clipped to [0,1]. Estimate sale bid by deducting the side's current half-spread, then model an additional half-cent and 3% haircut on sale. Require expected revenue on the shares bought for $1 at the observed worst entry price minus $1.02 to clear 0, 3 or 8 cents. Select the higher expected return subject to eligibility. First attempt consumes the window. Restrict the signal to combined ask premium ≤ 2 cents. As a separate comparison, at 3 cents only, use the same entry signal but hold until settlement. Two horizons × four rules = eight variants.

Buy at s + 5 s using protocol 9's terms. Sell all shares at s + horizon after committing five seconds before that sale. Require the decision and arrival bid to cover the shares, no bid drop of more than 3% over execution, and a valid two-sided market throughout those two observations. Sale cash = shares × max(0, bid − 0.005 − stress) × 0.97 rounded down to micro-CASH. Charge 1¢ for each completed transaction. If the sale fails, keep the position to normal settlement and count the failed sale. Reserve $1.02 until sale + 60 s or the original settlement proxy. Use +1¢ per share of stress on both legs. In the 10 s replay the arrival times are s + 10 and s + horizon + 5. All attempts finish by second 595.

Use the same $5 gross daily cap, chronological design screen and later gates from protocol 9. At most three finalists. Require the joint exact weekly sign-flip threshold ≤ 0.05/19 across protocols 9–14 and disclose the full family count. Treat an apparent profit as suspect if the selling evidence is sparse or the trades are concentrated in crossed-book periods. No optimization based on the later outcomes.
