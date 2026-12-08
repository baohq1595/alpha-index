# Server down with open positions

**What still protects the trades.** Every open trade has its stop (and targets) on the exchange. They work with the
desk down. What stops working: new stops after a fill, stop moves (trailing, break-even), guardian alerts, `/panic`,
and the reconciliation.

## Steps

1. Look at the exchange (Binance app: Futures, Positions and Open Orders). Every desk position needs a working stop
   order (a conditional `STOP_MARKET`, close position, mark-price trigger; its client algo id is `trd_…-sl-…`).
   - A position without a stop, with the desk not coming back within minutes: place a protective order or close the
     position in the app. Write down what was done; the desk will not know it (see the hand-close note below).
2. Find why the server is down:
   - process gone: start it ([restart.md](restart.md)) and read the last lines of the log before the start for
     `startup failed`, `uncaught exception`, `unhandled rejection`;
   - host down (VPS, Mac asleep): bring the host back, then start the server.
3. After the start, let the reconciler run (it runs before any card can execute) and check:
   - `/status`: job `reconcile` ok, trading state;
   - `/pos`: every trade with a stop, none with **no working stop**;
   - alerts from the startup pass: `RECON_STOP_PLACED` (a stop was missing; now placed), `RECON_SYNCED_FLAT` (a
     trade closed on the exchange while the desk was down: its stop or target filled), `RECON_ADOPTED` (see
     [unknown-position.md](unknown-position.md)), `RECON_MISMATCH`.
4. Compare `/pnl` and the exchange's trade history for the downtime.

**Hand closes.** A position closed in the exchange app by an order the desk did not place leaves the trade open in the
DB with no position on the exchange. The reconciler reports `RECON_MISMATCH` (`size:<instrument>`, local vs venue
quantity) and halts the desk after 5 minutes (`reconMismatchHaltMs`); `/resume` stays refused while the mismatch
remains. The desk has no command to settle it. Prefer closing through the desk whenever it runs (web desk Close,
`POST /api/trades/<id>/close`, `/panic`). If a hand close happened, record the trade id, the time and the fill
price, keep the desk `HALTED`, and settle the trade row by a reviewed fix with a snapshot taken first
(`pnpm backup snapshot --db live`).
