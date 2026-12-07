"""Backtest data scope (owner decision, 7 Dec 2026): only the top 30 coins by market cap as of now; extend later.

Input: a CoinGecko /api/v3/coins/markets snapshot (vs_currency=usd, order=market_cap_desc, per_page=150), saved as
data/evaluation/family-gate-2026-12/coingecko_markets_2026-12-07.json. Matched to binance-usdm USDT perps in
market.db that are trading today (a leading 1000/1000000/1M on the base is stripped: 1000SHIB -> SHIB).
Left out: stablecoins, wrapped/staked copies (WBTC, stETH...), gold tokens (XAUT, PAXG), coins with no USDT-M perp.
Output: tables/backtest_universe_top30_mcap_2026-12-07.csv, and per symbol what market.db holds (1d/1h bars, funding).
"""
import csv
import json
import re
import sys

from common import OUT, TABLES, market

snap = sys.argv[1] if len(sys.argv) > 1 else str(OUT / "coingecko_markets_2026-12-07.json")
d = json.load(open(snap))
con = market()
perps = {}
for sym, base in con.execute("SELECT venue_symbol, base FROM instruments WHERE venue='binance-usdm' AND market='perp' AND quote='USDT' AND status='trading'"):
    perps.setdefault(re.sub(r"^(1000000|1000|1M)", "", base).upper(), sym)
STABLE = {"usdt", "usdc", "usde", "dai", "fdusd", "usd1", "pyusd", "usds", "susde", "usdtb", "bsc-usd", "buidl", "usd0", "rlusd", "usdf", "tusd",
          "gho", "frax", "usdg", "bfusd", "usyc", "ousd", "usdd", "usdy", "eursafo", "figr_heloc"}
WRAPPED = {"wbtc", "weth", "steth", "wsteth", "weeth", "wbeth", "cbbtc", "jitosol", "lbtc", "reth", "meth", "solvbtc", "bnsol", "cbeth", "wbt"}
GOLD = {"xaut", "paxg"}
top = []
for x in d:
    s = x["symbol"].lower()
    if s in STABLE | WRAPPED | GOLD or s.upper() not in perps:
        continue
    top.append((x["market_cap_rank"], s.upper(), x["name"], x["market_cap"], perps[s.upper()]))
    if len(top) == 30:
        break
rows = []
for i, (rk, base, name, mc, sym) in enumerate(top, 1):
    inst = f"binance-usdm:{sym}"
    q = lambda tf: con.execute("SELECT count(*), date(min(open_time)/1000,'unixepoch') FROM candles WHERE instrument_id=? AND tf=?", (inst, tf)).fetchone()
    n1d, f1d = q("1d")
    n1h, f1h = q("1h")
    nf, ff = con.execute("SELECT count(*), date(min(funding_time)/1000,'unixepoch') FROM funding_rates WHERE instrument_id=?", (inst,)).fetchone()
    onb = con.execute("SELECT date(onboard_at/1000,'unixepoch') FROM instruments WHERE id=?", (inst,)).fetchone()[0]
    rows.append([i, rk, base, name, mc, sym, onb, n1d, f1d, n1h, f1h, nf, ff])
out = TABLES / "backtest_universe_top30_mcap_2026-12-07.csv"
with open(out, "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["n", "coingecko_mcap_rank", "base", "name", "market_cap_usd", "binance_usdm_symbol", "perp_onboard", "bars_1d", "first_1d", "bars_1h", "first_1h", "funding_rows", "first_funding"])
    w.writerows(rows)
for r in rows:
    print(r)
