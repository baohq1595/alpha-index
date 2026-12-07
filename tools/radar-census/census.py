"""AR-0 band census: how many Binance perps, spot pairs and Alpha tokens sit in the small-cap band today.

Read-only, public endpoints, no key. Market cap = Binance's own circulating supply x last price:
  perps  -> /futures/data/openInterestHist CMCCirculatingSupply (in contract units, so 1000PEPE needs no rescale)
  spot   -> the product list's `cs` field (unofficial endpoint; this script also checks it against the perp figure)
  alpha  -> the Alpha token list's marketCap
Run: python3 tools/radar-census/census.py > docs/research/attention-2026-12/census.json
"""
import json
import sys
import time
import urllib.request
from statistics import median

LO, HI = 5e6, 100e6
VOL_FLOOR = 1e6
OI_FLOOR = 1e6
DEPTH_FLOOR = 20e3
SPREAD_MAX_BP = 30
STABLES = {"USDC", "FDUSD", "TUSD", "USDP", "DAI", "BUSD", "USDE", "USD1", "RLUSD", "PYUSD", "XUSD", "EUR", "EURI", "AEUR", "BFUSD", "USDS"}


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "census/1"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read())


def depth_2pct(book):
    bids = [(float(p), float(q)) for p, q in book["bids"]]
    asks = [(float(p), float(q)) for p, q in book["asks"]]
    if not bids or not asks:
        return None, None
    mid = (bids[0][0] + asks[0][0]) / 2
    spread_bp = (asks[0][0] - bids[0][0]) / mid * 1e4
    d = sum(p * q for p, q in bids if p >= mid * 0.98) + sum(p * q for p, q in asks if p <= mid * 1.02)
    return spread_bp, d


def perps():
    ei = get("https://fapi.binance.com/fapi/v1/exchangeInfo")
    syms = [s for s in ei["symbols"] if s["status"] == "TRADING" and s["contractType"] == "PERPETUAL" and s["quoteAsset"] == "USDT"]
    t24 = {t["symbol"]: t for t in get("https://fapi.binance.com/fapi/v1/ticker/24hr")}
    now = time.time() * 1000
    rows = []
    for s in syms:
        sym = s["symbol"]
        try:
            h = get(f"https://fapi.binance.com/futures/data/openInterestHist?symbol={sym}&period=1d&limit=1")
        except Exception as e:  # noqa: BLE001
            print(f"skip {sym}: {e}", file=sys.stderr)
            continue
        time.sleep(0.32)
        t = t24.get(sym, {})
        price = float(t.get("lastPrice", 0) or 0)
        supply = float(h[0]["CMCCirculatingSupply"]) if h and h[0].get("CMCCirculatingSupply") not in (None, "") else 0.0
        oi_usd = float(h[0]["sumOpenInterestValue"]) if h else 0.0
        rows.append({
            "symbol": sym, "base": s["baseAsset"], "mcap": supply * price if supply > 0 else None, "vol24h": float(t.get("quoteVolume", 0) or 0),
            "oi_usd": oi_usd, "age_days": (now - s.get("onboardDate", now)) / 86_400_000,
        })
    return rows


def spot():
    data = get("https://www.binance.com/bapi/asset/v2/public/asset-service/product/get-products?includeEtf=true")["data"]
    rows = []
    for p in data:
        if p.get("q") != "USDT" or p.get("st") != "TRADING" or p.get("etf"):
            continue
        cs, c = p.get("cs"), float(p.get("c") or 0)
        rows.append({"symbol": p["s"], "base": p["b"], "mcap": (float(cs) * c) if cs else None, "vol24h": float(p.get("qv") or 0)})
    return rows


def alpha():
    data = get("https://www.binance.com/bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list")["data"]
    rows = []
    for a in data:
        mc = a.get("marketCap")
        rows.append({"symbol": a.get("alphaId"), "base": a.get("symbol"), "mcap": float(mc) if mc not in (None, "") else None,
                     "vol24h": float(a.get("volume24h") or 0), "listingCex": bool(a.get("listingCex")), "offline": bool(a.get("offline"))})
    return rows


def add_depth(rows, base_url, path, limit, pause):
    for r in rows:
        try:
            spread, d = depth_2pct(get(f"{base_url}{path}?symbol={r['symbol']}&limit={limit}"))
        except Exception as e:  # noqa: BLE001
            print(f"depth skip {r['symbol']}: {e}", file=sys.stderr)
            spread, d = None, None
        r["spread_bp"], r["depth2_usd"] = spread, d
        time.sleep(pause)


def in_band(r):
    return r["mcap"] is not None and LO <= r["mcap"] < HI and r["base"].upper() not in STABLES


def summary(name, rows, extra_floor=None):
    band = [r for r in rows if in_band(r)]
    out = {
        "listed": len(rows), "with_mcap": sum(r["mcap"] is not None for r in rows), "in_band": len(band),
        "band_vol_ge_1m": sum(r["vol24h"] >= VOL_FLOOR for r in band),
        "band_median_vol24h": median([r["vol24h"] for r in band]) if band else None,
        "band_mcap_buckets": {
            "5-20M": sum(r["mcap"] < 20e6 for r in band), "20-50M": sum(20e6 <= r["mcap"] < 50e6 for r in band),
            "50-100M": sum(r["mcap"] >= 50e6 for r in band),
        },
    }
    if extra_floor:
        out.update(extra_floor(band))
    return name, out, band


def perp_floors(band):
    ok = [r for r in band if r["vol24h"] >= VOL_FLOOR and r["oi_usd"] >= OI_FLOOR
          and (r.get("spread_bp") or 1e9) <= SPREAD_MAX_BP and (r.get("depth2_usd") or 0) >= DEPTH_FLOOR]
    return {"band_pass_all_floors": len(ok), "band_pass_floors_age_ge_30d": sum(r["age_days"] >= 30 for r in ok),
            "band_oi_ge_1m": sum(r["oi_usd"] >= OI_FLOOR for r in band)}


def spot_floors(band):
    ok = [r for r in band if r["vol24h"] >= VOL_FLOOR and (r.get("spread_bp") or 1e9) <= SPREAD_MAX_BP and (r.get("depth2_usd") or 0) >= DEPTH_FLOOR]
    return {"band_pass_all_floors": len(ok)}


def main():
    at = time.strftime("%Y-%m-%dT%H:%MZ", time.gmtime())
    p, s, a = perps(), spot(), alpha()
    add_depth([r for r in p if in_band(r)], "https://fapi.binance.com", "/fapi/v1/depth", 500, 0.3)
    add_depth([r for r in s if in_band(r)], "https://api.binance.com", "/api/v3/depth", 500, 0.15)
    # spot supply check: the same coin's market cap from the perp supply vs the spot product list
    pm = {r["base"].upper(): r["mcap"] for r in p if r["mcap"]}
    pairs = [(r["base"].upper(), r["mcap"], pm[r["base"].upper()]) for r in s if r["mcap"] and r["base"].upper() in pm]
    ratio = [sm / pm_ for _, sm, pm_ in pairs]
    within10 = sum(0.9 <= x <= 1.1 for x in ratio)
    perps_only = {r["base"].upper() for r in p}
    spot_only_band = [r for r in s if in_band(r) and r["base"].upper() not in perps_only]
    res = {"at": at, "band": [LO, HI], "floors": {"vol24h": VOL_FLOOR, "oi": OI_FLOOR, "depth2": DEPTH_FLOOR, "spread_bp": SPREAD_MAX_BP}}
    for name, out, band in (summary("perps", p, perp_floors), summary("spot", s, spot_floors), summary("alpha", a)):
        res[name] = out
        res[name + "_band_symbols"] = sorted(r["symbol"] for r in band)
    res["alpha"]["in_band_not_on_cex"] = sum(1 for r in a if in_band(r) and not r["listingCex"] and not r["offline"])
    res["spot"]["band_spot_only"] = len(spot_only_band)
    res["spot_supply_check"] = {"coins_on_both": len(pairs), "spot_mcap_within_10pct_of_perp": within10,
                                "median_ratio": median(ratio) if ratio else None}
    json.dump(res, sys.stdout, indent=1, sort_keys=True)


if __name__ == "__main__":
    main()
