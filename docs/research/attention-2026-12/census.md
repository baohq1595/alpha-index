# AR-0 band census, 7 Dec 2026 (07:42 UTC)

How many coins sit in the radar's small-cap band today (market cap ≥ $5M and < $100M), from Binance's own
data only. Script: `tools/radar-census/census.py` (public endpoints, no key). Raw output: `census.json`.

Market cap = circulating supply × last price:

- USDT-M perps: `CMCCirculatingSupply` from `/futures/data/openInterestHist` (it is in contract units: 1000PEPE's
  figure is 413.8B, PEPE's real supply / 1000, so no rescale is needed).
- Spot: the product list's `cs` field (unofficial endpoint).
- Alpha: the token list's `marketCap`.

| Market | Listed | In band | 24h vol ≥ $1M | Pass all floors |
|---|---|---|---|---|
| USDT-M perps | 517 | **373** | 279 | **254** |
| Spot (USDT pairs) | 536 | 300 | 64 | 52 |
| Alpha tokens | 688 | 267 | 54 | — |

- Floors: 24h volume ≥ $1M, spread ≤ 30 bp, ±2% depth ≥ $20k (both sides added, from a 500-level book), perps
  OI ≥ $1M.
- Perps by cap: 187 at $5–20M, 126 at $20–50M, 60 at $50–100M. Median 24h volume in the band: $1.75M.
- Spot-only coins in the band (no perp): 54. Alpha tokens in the band not on Binance's CEX: 172.
- **Spot supply check:** for 352 coins with both a perp and a spot pair, the spot product list's market cap is within
  10% of the perp figure for 342 (median ratio 1.004). The unofficial `cs` field is usable as a spot supply source.
- 8 perps with non-ASCII symbols (e.g. `币安人生USDT`) were skipped by the census script (URL encoding); the
  desk's own HTTP client encodes them.

What it means for the build:

- The band is bigger than expected: ~370 perps, ~250 tradeable by the floors. The hourly radar job fetches each
  member in parallel (4 at a time) and stays well inside the rate limits (~18 request weight per member per hour).
- The first build covers USDT-M perps. Spot-only and Alpha rows are a follow-up (both are watch-only for longs after
  a spike anyway: they cannot be shorted).
