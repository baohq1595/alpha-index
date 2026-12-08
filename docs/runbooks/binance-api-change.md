# Binance API change suspected

**Symptoms.** New error codes or messages in the log, orders refused with codes the desk does not map, fields
missing from responses, a contract test failing at night, or a Binance announcement of an API change.

The adapter maps the refusals it knows (`REJECT_REASON` in `adapters/venue-binance/src/execution.ts`: -5022, -2019,
-4164, -2022, -2021, -4120, -4015, -4061, -4130, and -2013/-2011 for "not found"). Any other 4xx with a code is
`VENUE_REJECTED` (not executed). Every failed request is logged as `venue request failed` with `status` and `code`.

## Steps

1. Send `/halt`. Exits and stops keep working; no new entry goes out on a path that may be broken.
2. List the codes seen recently:
   ```bash
   grep '"msg":"venue request failed"' data/logs/server-local.log | grep -o '"endpoint":"[^"]*"\|"code":-\?[0-9]*' | paste - - | sort | uniq -c | sort -rn | head
   ```
   Codes not in the list above, or a known code on an endpoint where it never appeared, point at the change.
3. Read the Binance derivatives change log (https://developers.binance.com/docs/derivatives/change-log) and, for
   spot, the spot change log, for the dates around the first new code.
4. Run the testnet contract suite. It never touches production and runs every order type the broker uses (GTX entry,
   algo stop with `closePosition`, reduce-only target, stop move, `/panic`, recovery by query, reconcile after a kill):
   ```bash
   pnpm testnet-suite                       # USDT-M and spot demo
   pnpm testnet-suite adapters/venue-hyperliquid   # Hyperliquid testnet, if it trades there
   ```
   It reads the key from `BINANCE_TESTNET_KEY` / `BINANCE_TESTNET_SECRET`, or from the trade key when `.env` has
   `BINANCE_TESTNET=true`. On a production desk, export the testnet pair in the shell for this run; it skips without
   a key. The recorded form (log plus a line in `data/testnet/nights.jsonl`) is `tools/testnet-nightly/run.sh`, or
   the web desk's Testnet page (`POST /api/testnet/run`).
5. Green: the change does not affect the desk's order paths. `/resume`.
6. Red: keep the desk halted (or `/panic` if open trades depend on a broken path, for example stop moves). Fix the
   adapter in `adapters/venue-binance/`, prove the fix with the contract suite in `tools/contract-tests` and the
   testnet suite, deploy ([restart.md](restart.md)), then `/resume`.
