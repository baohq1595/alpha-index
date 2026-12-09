# Exit management in open-source trading bot frameworks

Research date: 2026-12-09. Doc pages read were the "stable" or "latest" versions on that date. Where a page or file shows no version, that is noted. GitHub source was read from the `master` branch on the same date.

## Freqtrade: custom_exit, custom_stoploss, minimal_roi, exit signals, trailing stops, timeouts, exit reasons, enter_tag linkage

### Takeaway
Freqtrade has the richest exit model of the frameworks covered. It combines static config (a stoploss, a time-decaying ROI table, trailing settings) with per-trade callbacks (`custom_exit`, `custom_stoploss`, `custom_roi`). Those callbacks see the `Trade` object, including `trade.enter_tag` and persistent per-trade custom data, so each setup can carry its own exit rules. Every exit is recorded with a reason string, and the backtester reports PnL per exit reason and per (enter_tag × exit_reason) pair.

### Cited Findings
**Static exit layers**
- `minimal_roi` is a dict that maps minutes since the trade opened to a minimum ROI. For example, `{"40": 0.0, "30": 0.01, "20": 0.02, "0": 0.04}` means:
  - exit at 4% at any time;
  - exit at 2% after 20 minutes;
  - exit at 1% after 30 minutes;
  - exit at break-even after 40 minutes.

  Fees are included. The timer starts at `trade.open_date`, even if a limit entry fills later. Keys can be scaled to candle counts with `timeframe_to_minutes()`. `minimal_roi = {}` disables it. — [Freqtrade Strategy Customization](https://www.freqtrade.io/en/stable/strategy-customization/)
- A `minimal_roi` value of `-1` "forces a time-limited exit". If unset, it defaults to `{"0": 10}`, which effectively disables it. — [Freqtrade Configuration](https://www.freqtrade.io/en/stable/configuration/)
- `stoploss` is a mandatory loss ratio, such as `-0.10`, with fees included. Trailing options:
  - `trailing_stop = True` turns trailing on.
  - `trailing_stop_positive` is the trail distance once the trade is in profit.
  - `trailing_stop_positive_offset` is the profit at which that positive trail activates.
  - `trailing_only_offset_is_reached` keeps the stop static until the offset is reached.

  Example: `stoploss=-0.10, trailing_stop_positive=0.02, trailing_stop_positive_offset=0.03, trailing_only_offset_is_reached=True` gives a static -10% stop until +3%, then a 2% trail. The docs warn: keep the trailing offset below minimal ROI, or ROI exits first. — [Freqtrade Stoploss](https://www.freqtrade.io/en/stable/stoploss/)
- `stoploss_on_exchange` places the stop on the exchange as soon as the entry fills. When trailing, the bot cancels the old stop order and replaces it, checking every `stoploss_on_exchange_interval` (default 60 s). If placing the stop fails, an `emergency_exit`, a market order by default, fires. — [Freqtrade Stoploss](https://www.freqtrade.io/en/stable/stoploss/)

**Signal exits**
- `populate_exit_trend()` sets `exit_long` or `exit_short` to 1, with an optional `exit_tag` column. `use_exit_signal=false` ignores these columns. If entry and exit signals collide on the same candle, the entry is ignored. — [Freqtrade Strategy Customization](https://www.freqtrade.io/en/stable/strategy-customization/)
- Exit gating options:
  - `exit_profit_only` and `exit_profit_offset`: the exit signal is active only above a given profit.
  - `ignore_roi_if_entry_signal`: "Do not exit if the entry signal is still active". This takes precedence over `minimal_roi` and `use_exit_signal`.

  — [Freqtrade Configuration](https://www.freqtrade.io/en/stable/configuration/)

**Per-trade callbacks**
- `custom_exit(self, pair, trade, current_time, current_rate, current_profit, **kwargs)`:
  - A non-empty string or `True` exits. The string becomes the exit reason, truncated at 64 characters.
  - `None` means no exit.
  - It ignores `exit_profit_only`, and it is not called when `use_exit_signal=False` or when an exit signal is already set.
  - Doc examples: `"rsi_below_80"` when profit is above 20% and RSI is below 80; `"unclog"` for a losing trade held longer than a day.

  — [Freqtrade Strategy Callbacks](https://www.freqtrade.io/en/stable/strategy-callbacks/)
- `custom_stoploss(..., after_fill: bool, **kwargs) -> float | None` needs `use_custom_stoploss=True`.
  - It returns a distance relative to `current_rate`. The sign is ignored. `None` means no change.
  - **It can only tighten**: a lower stop is ignored.
  - It is called on every iteration (about every 5 s live). In backtesting, `current_rate` is the candle high (low for shorts).
  - With `after_fill=True` (called after an order fills), the stop may move in either direction, including wider.
  - Helpers: `stoploss_from_open()` converts an entry-relative stop, and `stoploss_from_absolute()` converts an absolute price.
  - Doc examples: a time-based stop that tightens after 60 and 120 minutes, per-pair stops, stepped stops that lock profit at +20/+25/+40%, and a parabolic-SAR stop.
  - Custom-stop exits are recorded as `trailing_stop_loss`.

  — [Freqtrade Strategy Callbacks](https://www.freqtrade.io/en/stable/strategy-callbacks/)
- `custom_roi(self, pair, trade, current_time, trade_duration, entry_tag, side, **kwargs) -> float | None` needs `use_custom_roi=True`. It receives `entry_tag` directly, and the docs show per-entry-tag and ATR-based examples. When both it and `minimal_roi` apply, the lower threshold wins. — [Freqtrade Strategy Callbacks](https://www.freqtrade.io/en/stable/strategy-callbacks/)
- `adjust_trade_position(...)` returns a positive stake to add or a negative stake to partially exit, optionally as an `(amount, tag)` tuple. It needs `position_adjustment_enable=True`, and `max_entry_position_adjustment` caps the number of added entries. — [Freqtrade Strategy Callbacks](https://www.freqtrade.io/en/stable/strategy-callbacks/); [Configuration](https://www.freqtrade.io/en/stable/configuration/)
- `confirm_trade_exit(..., exit_reason, ...) -> bool` is a last veto on any exit. Documented `exit_reason` values: `roi`, `stop_loss`, `stoploss_on_exchange`, `trailing_stop_loss`, `exit_signal`, `force_exit`, `emergency_exit`. Live evaluation order is `exit_signal`/`custom_exit`, then `stop_loss`, then `roi`, then `trailing_stop_loss`. The docs warn that vetoing a stoploss can cause large losses. — [Freqtrade Strategy Callbacks](https://www.freqtrade.io/en/stable/strategy-callbacks/)
- `order_filled(pair, trade, order, current_time)` runs after any fill. The docs use it to snapshot entry context, for example `trade.set_custom_data(key="entry_candle_high", value=last_candle["high"])`. — [Freqtrade Strategy Callbacks](https://www.freqtrade.io/en/stable/strategy-callbacks/)

**Timeouts ("unclean" exits)**
- `unfilledtimeout.entry` and `.exit` cancel unfilled orders after N minutes or seconds. An exit order is re-placed while the exit signal remains. After `exit_timeout_count` exit timeouts, an emergency exit fires (0 disables this). — [Freqtrade Configuration](https://www.freqtrade.io/en/stable/configuration/)
- `check_entry_timeout` and `check_exit_timeout` give custom cancel logic per open order (return `True` to cancel). `unfilledtimeout` wins if it expires first. — [Freqtrade Strategy Callbacks](https://www.freqtrade.io/en/stable/strategy-callbacks/)

**Setup context: enter_tag and per-trade custom data**
- Setting `enter_tag`:
  - It is written in `populate_entry_trend`, and multiple signals are concatenated into it.
  - `custom_exit` reads `trade.enter_tag`. The doc example is `if "long_signal_rsi" in trade.enter_tag and rsi > 80: return "exit_signal_rsi"`.
  - It is capped at 255 characters.
  - There is one tag column for both longs and shorts, and the last write wins.

  — [Freqtrade Advanced Strategy](https://www.freqtrade.io/en/stable/strategy-advanced/)
- Persistent per-trade data:
  - API: `trade.set_custom_data(key, value)`, `get_custom_data(key, default)`, `get_custom_data_entry`, `delete_custom_data`.
  - Values are stored in the DB and must be JSON-serializable. Small, simple values are recommended.
  - Doc pattern: `bot_loop_start` sets an `entry_type`, `adjust_entry_price` counts adjustments, and `custom_exit` branches on both.
  - The class-level `custom_info` dict is deprecated because it is lost on restart.

  — [Freqtrade Advanced Strategy](https://www.freqtrade.io/en/stable/strategy-advanced/)

### Inferences
- Freqtrade's "thesis" is implicit: `enter_tag` plus `custom_data`, interpreted inside callbacks. No declarative invalidation object exists. The usual pattern is `if setup in trade.enter_tag: check setup-specific condition → return "setup_invalidated_reason"`.
- Two design ideas worth copying:
  - the stop can only tighten, except after a fill;
  - each exit carries a free-form reason string, which then drives the analysis tables.
- The time-decaying ROI table is a compact way to encode "the thesis should have paid by now". The target falls over time, and a `-1` row forces a time exit.

### Gaps
- No precedence list was found in the docs between `ignore_roi_if_entry_signal`, the ROI table and `custom_exit` beyond the order given above.
- I did not open the community freqtrade-strategies or NostalgiaForInfinity repos for real-world exit examples. The docs examples above are the only ones cited.
- The custom-data example in the docs has a syntax error (`and if`), so copy it carefully. — [Freqtrade Advanced Strategy](https://www.freqtrade.io/en/stable/strategy-advanced/)

## Hummingbot V2 executors: PositionExecutor triple barrier, and how controllers close early

### Takeaway
Hummingbot V2 gives each position its own `PositionExecutor`. The executor's config fixes stop loss, take profit, time limit and trailing stop at creation. It checks them on every tick against **net PnL % after fees**, and it records a typed `CloseType`. Early or discretionary exits come from the parent controller calling `early_stop`, which yields `EARLY_STOP`, or `POSITION_HOLD` if `keep_position=True`.

### Cited Findings
- `CloseType` enum values: TIME_LIMIT=1, STOP_LOSS=2, TAKE_PROFIT=3, EXPIRED=4, EARLY_STOP=5, TRAILING_STOP=6, INSUFFICIENT_BALANCE=7, FAILED=8, COMPLETED=9, POSITION_HOLD=10. — [hummingbot/strategy_v2/models/executors.py (master)](https://github.com/hummingbot/hummingbot/blob/master/hummingbot/strategy_v2/models/executors.py)
- `control_barriers` order of checks:
  - Only once the entry has filled above minimum size and notional: stop loss, then trailing stop, then take profit.
  - Always, filled or not: time limit.

  — [position_executor.py (master)](https://github.com/hummingbot/hummingbot/blob/master/hummingbot/strategy_v2/executors/position_executor/position_executor.py)
- Stop loss fires when `net_pnl_pct <= -stop_loss`, with a market close. — [position_executor.py](https://github.com/hummingbot/hummingbot/blob/master/hummingbot/strategy_v2/executors/position_executor/position_executor.py)
- Take profit can work two ways:
  - as a resting limit at `entry_price*(1±tp)`, placed after the fill while price is within the activation bounds;
  - as a market close when `net_pnl_pct >= take_profit`.

  — [position_executor.py](https://github.com/hummingbot/hummingbot/blob/master/hummingbot/strategy_v2/executors/position_executor/position_executor.py)
- Trailing stop has three steps:
  - **Activate**: once `net_pnl_pct > activation_price`, the trigger is set to `net_pnl_pct - trailing_delta`.
  - **Ratchet**: the trigger moves up when `net_pnl_pct - trailing_delta` exceeds it.
  - **Exit**: when `net_pnl_pct < trigger`, the executor closes with `TRAILING_STOP`.

  Both parameters are profit fractions, not prices, despite the name `activation_price`. — [position_executor.py](https://github.com/hummingbot/hummingbot/blob/master/hummingbot/strategy_v2/executors/position_executor/position_executor.py); [Condor docs: Position Executor](https://condor.hummingbot.org/executors/position-executor.md)
- Time limit:
  - `end_time = config.timestamp + time_limit`, so the clock starts when the executor is created, not at fill. The Condor docs say the same.
  - On expiry the executor closes with `TIME_LIMIT`.
  - If it is already expired at start, the close type is `EXPIRED`.

  — [position_executor.py](https://github.com/hummingbot/hummingbot/blob/master/hummingbot/strategy_v2/executors/position_executor/position_executor.py); [Condor docs](https://condor.hummingbot.org/executors/position-executor.md)
- `early_stop(keep_position=False)` sets `EARLY_STOP` and market-closes what is left. With `keep_position=True` it sets `POSITION_HOLD`: the position stays open, and fills are handed to the controller's position hold. — [position_executor.py](https://github.com/hummingbot/hummingbot/blob/master/hummingbot/strategy_v2/executors/position_executor/position_executor.py); [Condor docs](https://condor.hummingbot.org/executors/position-executor.md)
- Order types per barrier: stop loss and time limit must be MARKET. Take profit can be MARKET, LIMIT or LIMIT_MAKER. Entry defaults to LIMIT. — [Condor docs](https://condor.hummingbot.org/executors/position-executor.md)
- `DirectionalTradingControllerConfigBase` defaults: `stop_loss` 0.03, `take_profit` 0.02, `time_limit` 2700 s, `trailing_stop` None (string form "activation,delta"), `cooldown_time` 300 s, `max_executors_per_side` 2. A single `triple_barrier_config` is shared by all executors. — [directional_trading_controller_base.py (master)](https://github.com/hummingbot/hummingbot/blob/master/hummingbot/strategy_v2/controllers/directional_trading_controller_base.py)
- In the base directional controller, `stop_actions_proposal` is a stub that returns `[]`. There is no signal-flip or invalidation logic in the base class, so subclasses must emit stop actions themselves. — [directional_trading_controller_base.py](https://github.com/hummingbot/hummingbot/blob/master/hummingbot/strategy_v2/controllers/directional_trading_controller_base.py)
- Two Hummingbot doc sites disagree on trailing-stop semantics. hummingbot.org describes it in time-based terms; Condor and the source code are profit-based. — [Condor docs](https://condor.hummingbot.org/executors/position-executor.md) vs [hummingbot.org Position Executor](https://hummingbot.org/strategies/v2-strategies/executors/positionexecutor/)

### Inferences
- This is the cleanest separation of concerns found:
  - **controller**: holds the thesis and decides to open, or to early-stop with a reason;
  - **executor**: mechanical barriers plus a typed close reason.
- A TypeScript desk could copy it closely: `PositionExecutor{barriers, status, closeType}` and a strategy-level `stopActionsProposal()` that returns `StopExecutorAction`s when the thesis is invalidated.
- `EARLY_STOP` is one undifferentiated close type. To get per-invalidation-rule stats, a desk would need an extra reason or sub-tag field. In Hummingbot that would come from the controller, not from `CloseType`.

### Gaps
- I did not read the DCA executor or the reference controllers (e.g. `macd_bb_v1`) to see real early-stop logic. That logic lives in subclasses or scripts.
- I could not confirm the `RunnableStatus` enum values. The source shows `RUNNING` and `SHUTTING_DOWN`, but the full list was not read.

## Jesse: update_position, should_cancel_entry, liquidate, events

### Takeaway
Jesse sets the stop loss and take profit in `go_long`/`go_short`, either as one `(qty, price)` tuple or as a list for partial exits. It re-evaluates the open position every candle in `update_position()`, where the strategy can trail, scale in, or `liquidate()`. Event hooks such as `on_reduced_position` move stops after partial fills. There is no per-trade thesis object; state goes in `self.vars`.

### Cited Findings
- Stop loss and take profit:
  - `self.stop_loss = qty, 80`
  - `self.take_profit = [(qty/2, 120), (qty/2, 140)]` for two take-profit levels; a stop loss can use a list too.

  — [Jesse: Entering and exiting](https://docs.jesse.trade/docs/strategies/entering-and-exiting)
- `update_position()` runs while a position is open. Doc examples:
  - trailing take profit: `self.take_profit = self.position.qty, self.high - 10`;
  - `self.liquidate()` on a condition, e.g. when RSI reaches 100;
  - adding size when `self.position.pnl_percentage > 5`.

  — [Jesse: Entering and exiting](https://docs.jesse.trade/docs/strategies/entering-and-exiting)
- `should_cancel_entry() -> bool` cancels an unfilled entry. It "does not affect your exit (take-profit and stop-loss) orders". — [Jesse: Entering and exiting](https://docs.jesse.trade/docs/strategies/entering-and-exiting)
- Event hooks:
  - `on_open_position(order)`
  - `on_close_position(order)`: check `order.is_take_profit` or `order.is_stop_loss`; Jesse cancels the remaining orders.
  - `on_increased_position`
  - `on_reduced_position`: the doc example moves the stop to breakeven, `self.stop_loss = 1, 100`, after the first take profit fills.
  - `on_cancel`: for clearing per-trade values.
  - route events (e.g. `on_route_open_position`), which can `liquidate()` based on another symbol's position.

  — [Jesse: Events](https://docs.jesse.trade/docs/strategies/events)
- Per-trade state is `self.vars`, updated in `before()`/`after()`. Cross-route state is `self.shared_vars`. — [Jesse: Entering and exiting](https://docs.jesse.trade/docs/strategies/entering-and-exiting); [Jesse: Events](https://docs.jesse.trade/docs/strategies/events)

### Inferences
- Jesse's model is "declare exits at entry, then mutate per bar". Combining `on_reduced_position` with a breakeven stop is a common, proven rule worth copying: after target 1 fills, move the stop to entry.
- Jesse has no typed exit-reason field beyond stop loss vs take profit on the order. A `liquidate()` exit carries no custom reason in the docs read.

### Gaps
- I did not read the `liquidate()` API details or Jesse's backtest metrics on exit types. Neither doc page covered them.

## NautilusTrader, QuantConnect LEAN, Backtrader, vectorbt

### Takeaway
- **Nautilus and Backtrader** model exits at the order level: brackets, OCO/OTO/OUO, trailing orders, GTD expiry. Discretionary exits come from strategy event handlers and timers.
- **LEAN** separates the thesis (an `Insight` with a validity period, which can be cancelled early) from risk management (`RiskManagementModel`s that liquidate and cancel the insight).
- **vectorbt** puts stop exits (SL, trailing SL, TP) ahead of signal exits, and allows per-bar stop adjustment through callbacks.

### Cited Findings
**NautilusTrader ("latest" docs, no version number shown)**
- Order-level exit tools:
  - Contingent orders: OTO, OCO, OUO.
  - Brackets attach take-profit and stop-loss children to an entry.
  - Trailing orders: `TRAILING_STOP_MARKET` and `TRAILING_STOP_LIMIT`. Offset types: PRICE, BASIS_POINTS, TICKS, PRICE_TIER. Trigger types include LAST_PRICE, BID_ASK, MARK_PRICE.
  - `reduce_only` orders.
  - `GTD` with `expire_time` gives time-bounded orders that end in the `EXPIRED` status.

  — [NautilusTrader Orders](https://nautilustrader.io/docs/latest/concepts/orders/)
- Strategy-level exit tools:
  - position handlers: `on_position_opened`, `on_position_changed`, `on_position_closed`;
  - clock: `set_time_alert` and `set_timer`, usable for time exits;
  - `close_position` and `close_all_positions`;
  - `market_exit()`, which cancels working orders and closes positions with `MARKET_EXIT`-tagged orders, then calls `post_market_exit()`;
  - `manage_gtd_expiry=True`;
  - `on_save` and `on_load` for persisting state.

  — [NautilusTrader Strategies](https://nautilustrader.io/docs/latest/concepts/strategies/)

**QuantConnect LEAN**
- An `Insight` is a prediction with `symbol`, `period` (a timedelta, a datetime, or a function), `direction`, and optional `magnitude`, `confidence`, `weight` and `tag`.
  - It can be closed early with `insight.cancel(utc_time)` or `insight.expire(utc_time)`.
  - Doc example: a 30-day long insight issued when RSI is below 20 should be cancelled if RSI rises above 30 after 10 days.
  - `Insight.group` ties legs together.

  — [LEAN Alpha key concepts](https://www.quantconnect.com/docs/v2/writing-algorithms/algorithm-framework/alpha/key-concepts)
- Built-in risk models:
  - `MaximumDrawdownPercentPerSecurity` (default 0.05): liquidates when unrealized loss passes the threshold.
  - `MaximumUnrealizedProfitPercentPerSecurity` (0.05): locks profit.
  - `TrailingStopRiskManagementModel` (0.05): peak-to-trough drawdown of unrealized profit.
  - `MaximumDrawdownPercentPortfolio` (optional `is_trailing`).
  - `MaximumSectorExposureRiskManagementModel`.
  - `NullRiskManagementModel`.

  A per-security trigger liquidates the security **and cancels its insights**. A portfolio trigger cancels all insights. — [LEAN Risk Management supported models](https://www.quantconnect.com/docs/v2/writing-algorithms/algorithm-framework/risk-management/supported-models)
- LEAN's `Trade` statistics object has `MAE` ("Maximum Adverse Excursion (as account currency)"), `MFE`, `EndTradeDrawdown` ("the amount of profit given back before the trade was closed"), `Duration`, `ProfitLoss`, `TotalFees`, `IsWin` and `OrderIds`. — [Lean Common/Statistics/Trade.cs (master)](https://github.com/QuantConnect/Lean/blob/master/Common/Statistics/Trade.cs)
- Trades can be grouped `FILL_TO_FILL` (the default) or `FLAT_TO_FLAT` (an open-to-close round trip), and matched FIFO. — [LEAN Trade statistics](https://www.quantconnect.com/docs/v2/writing-algorithms/trading-and-orders/trade-statistics)

**Backtrader (bracket orders since release 1.9.37.116; docs © 2015-2024)**
- `buy_bracket` and `sell_bracket` return `[main, stop, limit]`.
  - The children stay inactive until the main order executes.
  - Cancelling the main order cancels the children.
  - When one child executes or is cancelled, the other is cancelled (OCO-like).

  `StopTrail` and `StopTrailLimit` exec types take `trailamount` or `trailpercent`. Exits are identified in `notify_order` by the ref of the completed child. — [Backtrader Bracket orders](https://www.backtrader.com/docu/order-creation-execution/bracket/bracket/)

**vectorbt (open-source docs; source commit 16eae93)**
- `Portfolio.from_signals` stop parameters:
  - `sl_stop` (a fraction), `sl_trail` (bool), `tp_stop`;
  - `stop_entry_price` and `stop_exit_price`;
  - `upon_stop_exit` (`StopExitMode`) and `upon_stop_update`;
  - `adjust_sl_func_nb` and `adjust_tp_func_nb`: per-bar callbacks that return a new stop and trailing flag, or a new take profit.

  Stop signals take priority: a stop executes before other signals in the bar, and only one order per symbol per bar is allowed. Conflict modes are `upon_long_conflict`, `upon_dir_conflict` and `upon_opposite_entry`. — [vectorbt Portfolio base API](https://vectorbt.dev/api/portfolio/base/)
- The vectorbt signal generator maps stop type codes 0=StopLoss, 1=TrailStop, 2=TakeProfit, -1=none. — [vectorbt signals generators](https://vectorbt.dev/api/signals/generators) (via search snippet; page not fetched in full)

### Inferences
- LEAN's `Insight` is the closest mainstream analogue to a "per-trade hypothesis": it has an explicit expiry and can be cancelled when its premise breaks, and risk models cancel insights when they liquidate. The desk's thesis object could mirror it: `{direction, period/expiry, confidence, tag, cancel(reason)}`.
- Nautilus and Backtrader show that the hard exits (stop, targets, expiry) belong on the venue or emulated order layer as OCO brackets. Soft thesis exits belong in event handlers that call a single "flatten" routine, like Nautilus's `market_exit`.
- vectorbt's rule "stops override signals within the bar" is a sensible precedence for backtesting a desk's invalidation rules without look-ahead.

### Gaps
- I could not verify the vectorbt PRO time stops (`td_stop`, `dt_stop`) or the trailing threshold `tsl_th`. The PRO tutorial page is members-only, and a fetch of a PRO URL was blocked. The open-source docs show no time-based stop parameter.
- I did not check whether vectorbt trade records expose MAE/MFE.
- LEAN's composite risk model and its `ManageRisk` return contract were not documented on the page read.

## Frameworks with an explicit per-trade "thesis" or "setup context" object and a lifecycle state machine

### Takeaway
None of the major frameworks ship a declarative thesis object with invalidation rules and states like entry → confirmed → running → invalidated. The nearest equivalents:
- LEAN `Insight`: period plus cancel.
- Freqtrade: `enter_tag` plus `custom_data` plus `custom_exit` returning a reason.
- Hummingbot: controller plus executor with typed `CloseType`, and `early_stop`.

Explicit "invalidation" fields appear only in blog-level LLM-trading designs, not in maintained frameworks.

### Cited Findings
- LEAN `Insight` is a time-bounded prediction with `period`, `tag` and `cancel()`. Cancellation is meant for "when the opportunity ends before the period does". — [LEAN Alpha key concepts](https://www.quantconnect.com/docs/v2/writing-algorithms/algorithm-framework/alpha/key-concepts)
- Hummingbot executor lifecycle includes RUNNING → SHUTTING_DOWN, with a terminal `CloseType` (including `EARLY_STOP` and `POSITION_HOLD`). — [position_executor.py](https://github.com/hummingbot/hummingbot/blob/master/hummingbot/strategy_v2/executors/position_executor/position_executor.py)
- Freqtrade per-trade custom data persists in the DB. Its docs explicitly use it to branch exit logic on entry type. — [Freqtrade Advanced Strategy](https://www.freqtrade.io/en/stable/strategy-advanced/)
- A web search for open-source repos combining a "thesis" or "invalidation" with a state machine found only articles:
  - an LLM analyst emitting a structured thesis with an `invalidation: str` field ("what would prove this thesis wrong"), with a separate rule-based risk engine;
  - order-state-machine write-ups (Polymarket, Kalshi);
  - a position-manager article arguing the position object should be the "single source of truth" for the trade lifecycle.

  These are blog posts, not maintained frameworks. — [youmind landing page](https://youmind.com/landing/x-viral-articles/claude-opus-5-5-trading-bot); [dev.to Polymarket order state machine](https://dev.to/mateosoul/designing-a-latency-aware-order-state-machine-for-a-polymarket-trading-bot-2lek); [dev.to position manager](https://dev.to/pydevtop/building-a-production-ready-position-manager-for-algorithmic-trading-55n4)
- Nautilus orders have an explicit status machine, including INITIALIZED, SUBMITTED, EMULATED, RELEASED, EXPIRED and FILLED, with `is_closed`, `is_open` and `is_inflight` helpers. This is at the order level, not the thesis level. — [NautilusTrader Orders](https://nautilustrader.io/docs/latest/concepts/orders/)

### Inferences
- A principled design for the desk could combine the proven parts:
  1. A Thesis or Setup object created at entry, like a LEAN Insight plus a Freqtrade `enter_tag`. It holds setup id, direction, expiry ("should have worked by T", like ROI decay or a Hummingbot `time_limit`), entry-context snapshot (like Freqtrade's `order_filled` → `set_custom_data`), and a list of named invalidation predicates.
  2. A per-trade executor with hard barriers (stop, targets, time limit, trailing), as in Hummingbot's PositionExecutor, using a stop that can only tighten (Freqtrade).
  3. An evaluation loop, like `custom_exit` or `update_position`, that checks the predicates each bar and returns a named reason. A hit triggers an early stop and the thesis moves to INVALIDATED.
  4. A typed, closed set of exit reasons plus a free-form sub-reason, so the analysis tables work.
- This synthesis is my inference. No single framework implements it.

### Gaps
- I found no maintained open-source framework with a first-class thesis/invalidation object or an entry → confirmed → running → invalidated state machine. Proprietary platforms were out of scope.

## Evaluating exit logic: exit-reason statistics, per-reason PnL, MFE/MAE

### Takeaway
Freqtrade has the best built-in exit analytics. It prints an exit-reason table, an enter-tag table and a mixed (enter_tag × exit_reason) table, and `backtesting-analysis` adds groupings plus indicator snapshots at entry and exit. LEAN is the main framework with first-class per-trade MAE, MFE and give-back (`EndTradeDrawdown`). Freqtrade has only `max_rate` and `min_rate`.

### Cited Findings
- Freqtrade's backtest output includes an **Exit Reason Stats** table with columns "Exit Reason, Exits, Avg Profit %, Tot Profit, Tot Profit %, Avg Duration, Win Draw Loss Win%". It also prints Enter Tag Stats and Mixed Tag Stats (enter tag × exit reason). The docs say the exit table shows which exit area needs work, for example losing `exit_signal` trades. — [Freqtrade Backtesting](https://www.freqtrade.io/en/stable/backtesting/)
- Backtest exit simulation assumptions:
  - within a candle, the order is exit signal, then stoploss, then ROI, then trailing stoploss;
  - low is assumed before high for the stoploss (protect capital first);
  - exit-signal exits fill at the next candle's open;
  - stoploss fills at the stop price, with 2× fees.

  `--timeframe-detail` (e.g. 1h with 5m) runs `custom_exit` and `custom_stoploss` on each sub-candle. — [Freqtrade Backtesting](https://www.freqtrade.io/en/stable/backtesting/)
- `freqtrade backtesting-analysis --analysis-groups`:
  - 0: win rate by enter_tag
  - 1: profit by enter_tag
  - 2: profit by enter_tag + exit_tag
  - 3: profit by pair + enter_tag
  - 4: profit by pair + enter_tag + exit_tag
  - 5: profit by exit_tag

  Other options:
  - `--enter-reason-list` and `--exit-reason-list` filters;
  - `--indicator-list` prints indicator values at entry and exit, suffixed "(entry)"/"(exit)";
  - `--rejected-signals`;
  - signal export via `--export=signals`.

  Trade-wide fields include `min_rate` and `max_rate`, the lowest and highest price seen during the position. — [Freqtrade Advanced Backtesting](https://www.freqtrade.io/en/stable/advanced-backtesting/)
- LEAN `Trade` has `MAE`, `MFE`, `EndTradeDrawdown` (profit given back before close), `Duration` and `IsWin`, all in account currency. — [Lean Trade.cs](https://github.com/QuantConnect/Lean/blob/master/Common/Statistics/Trade.cs)
- Hummingbot records a `CloseType` per executor, which allows grouping PnL by barrier type: TP, SL, trailing, time limit, early stop. — [executors.py](https://github.com/hummingbot/hummingbot/blob/master/hummingbot/strategy_v2/models/executors.py)

### Inferences
- A minimum evaluation kit for the desk, modelled on Freqtrade plus LEAN, would include:
  - per-exit-reason tables: count, average and total PnL, average duration, W/D/L;
  - a setup × exit-reason matrix;
  - per-trade MFE, MAE and give-back.

  Give-back (MFE minus realised PnL) is what tells you whether an early-exit rule cuts winners or saves losers.
- Freqtrade's intra-candle assumptions (stop before target, low before high) are a conservative default worth copying in any replay of invalidation rules.

### Gaps
- LEAN's source comments do not define how MAE and MFE are computed, beyond the currency unit.
- I found no framework doc that directly evaluates an "early exit vs hold-to-barrier" counterfactual. That would have to be built: replay each invalidated trade to its original stop, target or expiry and compare.
