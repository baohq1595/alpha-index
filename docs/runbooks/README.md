# Runbooks

Short procedures for the desk in operation. Each one lists what the desk already does on its own, then the steps.

| Situation | Runbook |
|---|---|
| Restart the server (update, config change, hung process) | [restart.md](restart.md) |
| Close everything now | [panic.md](panic.md) |
| An order stuck in `unknown`, `submitting` or `intent`, or an alert `ORDER_UNKNOWN` | [stuck-order.md](stuck-order.md) |
| "Stale data" alert, `/status` shows a feed `stale` or `DOWN` | [stale-stream.md](stale-stream.md) |
| Binance (or Hyperliquid) down or failing | [exchange-outage.md](exchange-outage.md) |
| Server down while positions are open | [server-down-open-positions.md](server-down-open-positions.md) |
| New error codes; a Binance API change suspected | [binance-api-change.md](binance-api-change.md) |
| A position on the exchange the desk did not open (`EXTERNAL_POSITION`) | [unknown-position.md](unknown-position.md) |
| Rotate an API key, a bot token or the admin token | [key-rotation.md](key-rotation.md) |
| LLM provider outage | [llm-outage.md](llm-outage.md) |
| "Clock skew" alert | [clock-skew.md](clock-skew.md) |
| A database is lost or damaged | [restore-from-backup.md](restore-from-backup.md) |

## Common commands

Run these from the checkout the desk runs from. The trading DB is `data/live.db` in `MODE=live` and `data/paper.db`
in `MODE=paper` (`DATA_DIR` in `.env`, default `./data`).

```bash
# the admin token and the API address (HTTP_BIND, default 127.0.0.1:8790), without printing the token
TOKEN=$(sed -n 's/^ADMIN_TOKEN=//p' .env)
API=http://127.0.0.1:8790

# health: trading state, feeds, job runs, analysis worker
curl -s -H "Authorization: Bearer $TOKEN" $API/api/health

# any owner command, as in Telegram (/status, /pos, /pnl, /halt, /resume, /panic)
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"text":"/status"}' $API/api/command

# the server's process id (by port: another checkout may run a second server on 8791)
lsof -nP -iTCP:8790 -sTCP:LISTEN
```

- Telegram commands and the web desk's command bar run the same handlers. `/halt`, `/resume`, `/panic`, `/pos`,
  `/pnl` are owner only.
- Alerts go to the owner's Telegram (`NOTIFIERS=telegram`) and to the web desk's Inbox (`GET /api/inbox`).
- Trading states: `ACTIVE` (entries allowed), `REDUCING` (no new entries; exits and stops work), `HALTED` (no new
  entries; `/resume` needs a clean reconciliation). Exits, stop moves toward safety and reduce-only orders work in
  every state.
- Logs are JSON lines on stdout. Where they go depends on how the server was started (see [restart.md](restart.md)).
  Filter by message, for example `grep '"msg":"broker alert"' data/logs/server-local.log`.
- Read the DB only with `sqlite3 -readonly`, never write to it while the server runs.
