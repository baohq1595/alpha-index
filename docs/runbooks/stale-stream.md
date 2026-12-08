# Stale stream

**Symptoms.** A guardian alert "Stale data: …" on a coin with an open trade; `/status` shows a venue `stale (SYMBOL:mark,
…)` or `DOWN`; cards rejected with `STALE_FEED`; log lines `stream disconnected`, `no pong: terminating stream`.

**What the desk does on its own.**
- A feed is stale past its limit: mark 5 s, book 3 s, funding and open interest 10 min, closed candles one bar plus
  60 s. A stale feed blocks new entries on that coin (`STALE_FEED`); exits and exchange stops are not affected.
- Market streams reconnect with backoff; a missing pong ends the socket and reconnects.
- The user stream (live) reconnects on its own, renews its listen key, and reconnects every 23 h before Binance's
  24 h cut. Each user-stream reconnect runs a reconciliation pass, because fills may have been missed.

## Steps

1. Look at `/status` (or `GET /api/health`, `feeds[].connected`, `feeds[].stale`, `feeds[].lastEventAgeMs`).
   - Every venue `DOWN`: the host's network or the exchange. Go to step 2.
   - One venue `DOWN`, the others `ok`: that exchange. See [exchange-outage.md](exchange-outage.md).
   - Connected but some symbols stale: step 3.
2. From the host, check the exchange answers:
   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' https://fapi.binance.com/fapi/v1/time
   curl -s -o /dev/null -w '%{http_code}\n' https://api.binance.com/api/v3/time
   ```
   `200` is fine. No answer: the host's network (Wi-Fi, proxy, VPS network); fix it, the streams come back on their
   own. `451`: the host's IP is in a blocked region; the desk cannot run from this host.
3. Follow the reconnects in the log:
   ```bash
   grep -E '"msg":"(stream connected|stream disconnected|stream error|no pong: terminating stream)"' data/logs/server-local.log | tail -20
   ```
   - Reconnects keep happening and the feed recovers each time: wait; nothing to do.
   - Only candle feeds stale (`SYMBOL:candles:1h`): check the `candle-sync:<venue>` job in `/status`. Its error
     names the failing request.
   - Connected for more than 5 minutes but a symbol stays stale, with REST answering (step 2): restart the server
     ([restart.md](restart.md)). Stops stay on the exchange.
4. With an open trade on a stale coin for more than a few minutes, decide on the trade from the exchange's own
   price: keep it (its stop works on the exchange's side) or close it from the desk (web desk Close, `/panic`).
5. A `Rate-limit ban` alert (market data, HTTP 418) means requests are refused until the time it names. Do not
   restart in a loop: each start makes more requests. Wait out the ban.
