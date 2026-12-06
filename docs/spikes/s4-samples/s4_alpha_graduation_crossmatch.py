"""Reproduce the S4 graduation numbers from three full public responses fetched 2026-12-06.

Usage: python -I s4_alpha_graduation_crossmatch.py ALPHA_TOKEN_LIST.json SPOT_EXCHANGEINFO.json FAPI_EXCHANGEINFO.json
  ALPHA_TOKEN_LIST  = GET https://www.binance.com/bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list
  SPOT_EXCHANGEINFO = GET https://data-api.binance.vision/api/v3/exchangeInfo?permissions=SPOT
  FAPI_EXCHANGEINFO = GET https://fapi.binance.com/fapi/v1/exchangeInfo
Matching is by symbol only (cexCoinName if set, else symbol), so it over-matches on symbol collisions; see the Traps section.
"""
import collections, json, sys

alpha = json.load(open(sys.argv[1]))["data"]
spot_bases = {s["baseAsset"] for s in json.load(open(sys.argv[2]))["symbols"]}
fut_bases = set()
for s in json.load(open(sys.argv[3]))["symbols"]:
    if s["contractType"] == "PERPETUAL" and s["quoteAsset"] == "USDT":
        b = s["baseAsset"]
        for p in ("1000000", "1000", "1M"):
            if b.startswith(p):
                b = b[len(p):]
        fut_bases.add(b)

C = collections.Counter
print("tokens", len(alpha))
for k in ("chainName", "listingCex", "cexStates", "offline", "offsell", "fullyDelisted", "cexOffDisplay", "onlineTge", "onlineAirdrop", "stockState"):
    print(k, dict(C(str(t.get(k)) for t in alpha)))
cnt = C()
for t in alpha:
    names = {t["symbol"], t["cexCoinName"] or t["symbol"]}
    cnt[(t["listingCex"], t["cexStates"], bool(names & spot_bases), bool(names & fut_bases))] += 1
print("(listingCex, cexStates, symbol_on_spot, symbol_on_usdm_perp) -> count")
for k, v in sorted(cnt.items(), key=lambda kv: -kv[1]):
    print(" ", k, v)
print("off-flags (offline, offsell, fullyDelisted, cexOffDisplay) where cexStates==1:",
      dict(C((t["offline"], t["offsell"], t["fullyDelisted"], t["cexOffDisplay"]) for t in alpha if t["cexStates"] == 1)))
sym = C(t["symbol"] for t in alpha)
print("symbols used by >1 Alpha token:", sorted(s for s, n in sym.items() if n > 1))
