# Key rotation

The server reads secrets from `.env` (mode 600) at startup only, so every rotation is: create the new secret, put
it in `.env`, restart, check, then revoke the old one. Never paste a secret in a shell command (it stays in the
history); edit `.env` with an editor. The logger redacts any field matching `key|secret|token`.

## Binance API keys (live)

1. On the desk's sub-account, create the new keys:
   - trade key: futures trading on, **withdrawals off**, **IP allow-list** = the desk host's IPv4;
   - read key: read only, withdrawals off.
2. Leave the old keys active. Put the new pairs in `.env`: `BINANCE_TRADE_KEY`, `BINANCE_TRADE_SECRET`,
   `BINANCE_READ_KEY`, `BINANCE_READ_SECRET`.
3. Restart ([restart.md](restart.md)) outside the minute after a bar close. The live guard reads the trade key's
   restrictions and refuses to start the live desk if it can withdraw, has no IP allow-list or cannot trade futures;
   the log line `live guard failed: not starting the live desk` lists the reasons.
4. Check: `live execution ready` in the log, `/status` job `reconcile` ok, `/pos` stops in place.
5. Delete the old keys on Binance.

A key without an IP allow-list that is unused for 30 days is deleted by Binance; the live guard requires the
allow-list anyway. Testnet keys (demo.binance.com) follow the same steps with `BINANCE_TESTNET=true`.

## Hyperliquid agent key

1. Approve a new agent (API) wallet for the account, on the network `HYPERLIQUID_TESTNET` names. Never use the
   account's own key: the guard refuses it.
2. Put its private key in `HYPERLIQUID_AGENT_KEY`; `HYPERLIQUID_ACCOUNT_ADDRESS` stays the account.
3. Restart. The Hyperliquid guard checks the agent is approved for this account and warns when the approval ends
   within 14 days.
4. Remove the old agent's approval.

## Telegram bot token

1. In @BotFather, revoke the token and get a new one.
2. Put it in `TELEGRAM_BOT_TOKEN`; restart.
3. Send `/status` from the owner account; it answers.

Between the revoke and the restart, no alert reaches Telegram. Do it while the web desk is open.

## Admin token (web desk and API)

1. Make a new one: `openssl rand -hex 32` (at least 32 characters), put it in `ADMIN_TOKEN`; restart.
2. The web desk asks for the token again. Update anything else that calls `/api` (scripts, a health check timer).

## LLM provider keys

`GEMINI_API_KEY` (or the service-account file named by `GEMINI_VERTEX_KEY_FILE`), and the keys the
OpenAI-compatible profiles name (`FIREWORKS_API_KEY`, `ZAI_API_KEY`, `DEEPSEEK_API_KEY`, `DASHSCOPE_API_KEY`).
Replace, restart, then revoke the old key at the provider. A missing key only turns the LLM features to templates
(see [llm-outage.md](llm-outage.md)).

## Off-machine backup key

The encrypt command reads its key from a file (`age -R <recipients file>` or `openssl … -pass file:<file>`).
Write the new key file, point `BACKUP_OFFSITE_ENCRYPT_CMD` at it, restart. Keep the old private key as long as
copies encrypted with it are kept off the machine.
