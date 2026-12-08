# /panic

**What it does.** Sets the trading state to `HALTED` first (nothing new can open), then closes every active trade
reduce-only at market and cancels unfilled entries. Exchange stops stay in place until each close fills. The reply
says whether the desk is flat and how long it took (testnet: 1.3 s). Every call is written to `audit_log` with the
actor.

## Steps

1. Send `/panic` by any route:
   - Telegram: `/panic` (owner's user id only);
   - web desk: the command bar, `/panic`;
   - API, when Telegram and the web page are unavailable:
     ```bash
     curl -s -X POST -H "Authorization: Bearer $TOKEN" $API/api/panic
     ```
     HTTP 200 means flat; HTTP 500 means at least one trade is still open (the body has `openTrades` and `error`).
2. Read the reply: `PANIC: flat in N s` is done. `PANIC: N trade(s) not flat` means a close did not fill or was
   refused:
   - run `/pos` to see which;
   - read the reply's `Error:` (`N trade(s) not flat`) and look for `CLOSE_REJECTED` alerts;
   - send `/panic` again (it is safe to repeat);
   - if still not flat, close that position in the Binance app (Futures, Positions, Close, Market). Then see the note
     on hand closes in [server-down-open-positions.md](server-down-open-positions.md).
3. Confirm on the exchange: no open position and no open order for the desk's symbols.
4. Stay `HALTED` until the cause is understood. To trade again, send `/resume`: in live mode it runs a reconciliation
   pass and refuses unless the pass finds no mismatch.

**If the server is down**, `/panic` is not available. Close positions in the Binance app and cancel their open
orders, then follow [server-down-open-positions.md](server-down-open-positions.md) before starting the desk.
