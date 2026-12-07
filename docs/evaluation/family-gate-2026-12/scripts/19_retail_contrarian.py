"""Retail-positioning contrarian stream on the top-30 coins (one new trial; N = 20). Research only.

18_oi.py found: when Binance's global long/short ACCOUNT ratio of a coin (mostly retail accounts) is more than 1
standard deviation below its own 90-day mean, the next 7 days rise +0.33 / +0.35 ATR on average (2022-23 / 2024-26)
against +0.06 / +0.11 otherwise, in every recent-momentum bucket. Rule fixed from that, before this run:
  long at the next daily open when gls_z <= -1 at the daily close (gls = daily mean of the 5-min ratio,
  z over the previous 90 days incl. today); 3 ATR(20) stop; exit at the close 7 days after entry; long only
  (the short side's information was weak in 2024-26). Costs as sim.py, funding charged.
One position per coin; plain and heat cap K = 4 (median of 20 tie-break orders).
Combination: daily R of this stream and of trend + crowded gate + K 4 (same risk per trade), summed; Sharpe, DSR,
correlation. Writes tables/retail_contrarian.csv.
"""
from __future__ import annotations

import importlib
import pickle

import numpy as np
import pandas as pd

from common import FROM_MS, OUT, TABLES, TO_MS, market
from sim import daily_r, dsr, load_series

Y = importlib.import_module("13_ytc_book")
SPLIT_MS = Y.SPLIT_MS
N = 20


def sharpe_dsr(dr, n):
    sr = dr.mean() / dr.std(ddof=1)
    m = dr - dr.mean()
    m2, m3, m4 = (m ** 2).mean(), (m ** 3).mean(), (m ** 4).mean()
    return sr * np.sqrt(365), dsr(sr, len(dr), m3 / m2 ** 1.5, m4 / m2 ** 2, n)[0]


def main():
    con = market()
    D = pd.read_parquet(OUT / "oi_daily.parquet")
    sig = D[D.gls_z <= -1]
    S, rows = {}, []
    for sym, g in sig.groupby("symbol"):
        inst = f"binance-usdm:{sym}"
        try:
            s = load_series(con, inst, "1d", "atr20")
        except IndexError:  # no daily frames stored for this coin (never in perp_core)
            print("skipped, no 1d frames:", sym)
            continue
        S[inst] = s
        for t in g.close_time:
            k = s.by_close.get(int(t))
            if k is None or not s.atr[k] > 0:
                continue
            e = k + 1
            if e > s.last or s.ot[e] != s.ct[k] + 1:
                continue
            px = s.o[e]
            tr = Y.manage(s, e, None, px, px - 3 * s.atr[k], 1.0, None, None, False, None, False, TO_MS, max_bars=7)
            if tr:
                rows.append({**tr, "instrument": inst, "setup": "retail", "signal_at": int(t)})
    T = pd.DataFrame(rows)
    closes = {k: (v.d_ct, v.d_c) for k, v in S.items()}
    St = pickle.loads((OUT / "series_trend.pkl").read_bytes())
    closes_all = {**{k: (v.d_ct, v.d_c) for k, v in St.items()}, **closes}
    trend_c = pd.read_parquet(OUT / "ytc_trades.parquet").query("setup == 'breakout' and not crowded_long")
    out = []
    for K in (None, 4):
        for sd in ([None] if K is None else range(20)):
            pt = Y.portfolio(T, K, sd)
            for per, lo, hi in (("all", FROM_MS, TO_MS), ("2021-23", FROM_MS, SPLIT_MS - 1), ("2024-26", SPLIT_MS, TO_MS)):
                st = Y.stats(pt, closes, N, lo, hi)
                out.append({"config": "retail contrarian", "K": K or 0, "seed": -1 if sd is None else sd, "period": per, **st})
            if K == 4:
                tp = Y.portfolio(trend_c, 4, sd)
                a = daily_r(pt, closes, FROM_MS, TO_MS)
                b = daily_r(tp, closes_all, FROM_MS, TO_MS)
                first = int((pt.opened_at.min() - FROM_MS) // 86_400_000)  # stream starts when gls_z exists
                for per, lo_i, hi_i in (("all", first, len(a)), ("2021-23", first, int((SPLIT_MS - FROM_MS) // 86_400_000)),
                                        ("2024-26", int((SPLIT_MS - FROM_MS) // 86_400_000), len(a))):
                    sa, _ = sharpe_dsr(a[lo_i:hi_i], N)
                    sb, _ = sharpe_dsr(b[lo_i:hi_i], N)
                    sc, dc = sharpe_dsr(a[lo_i:hi_i] + b[lo_i:hi_i], N)
                    out.append({"config": "combined: trend+crowded+K4 + retail K4", "K": 4, "seed": sd, "period": per,
                                "sr_retail": sa, "sr_trend": sb, "sr_annual": sc, "dsr": dc,
                                "corr": float(np.corrcoef(a[lo_i:hi_i], b[lo_i:hi_i])[0, 1])})
    R = pd.DataFrame(out).groupby(["config", "K", "period"]).median(numeric_only=True).reset_index()
    R.to_csv(TABLES / "retail_contrarian.csv", index=False, float_format="%.4f")
    pd.set_option("display.width", 250)
    cols = [c for c in ["config", "K", "period", "n", "sum_net", "mean", "t", "gross", "cost", "win", "sr_annual", "dsr",
                        "sr_retail", "sr_trend", "corr"] if c in R]
    print(R[cols].round(3).to_string())
    # per-year robustness for the plain stream
    pt = Y.portfolio(T)
    pt["year"] = pd.to_datetime(pt.opened_at, unit="ms").dt.year
    print(pt.groupby("year").net_r.agg(["size", "mean", "sum"]).round(3).to_string())
    print(pt.groupby(pt.instrument.str.replace("binance-usdm:", "")).net_r.sum().sort_values().round(1).to_string())


if __name__ == "__main__":
    main()
