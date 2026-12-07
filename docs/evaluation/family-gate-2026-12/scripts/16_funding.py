"""Funding as a positioning signal on perp_core daily bars (research only; read-only on market.db).

Feature at each daily close: f3d = sum of funding rates settled in the last 72 h (normalises 8 h / 4 h / 1 h
intervals), and its cross-sectional percentile among perp_core coins that day.
Part A, information: directional move from the next open to the close h days later (h = 1, 3, 7), in ATR(20) units,
by funding decile; also excess over the same-day equal-weight average of all coins (market-neutral).
Part B, trend filter: trend@1.0.0's 982 trades split by the funding percentile at the signal, per side.
Part C, one pre-declared stream (fixed before any result): each day, fade the crowd at the extremes:
  short the coins in the top funding decile when f3d > 0, long the bottom decile when f3d < 0;
  next-open market entry, 3 ATR(20) stop, exit at the close after 3 days; costs as sim.py, funding paid/received.
  One position per coin; plain and K = 4 per side. Periods 2021-23 / 2024-26. Correlation of its daily R with trend.
Writes tables/funding_deciles.csv, funding_trend_filter.csv, funding_stream.csv.
"""
from __future__ import annotations

import importlib
import math
import pickle

import numpy as np
import pandas as pd

from common import DAY, FROM_MS, OUT, TABLES, TO_MS, market
from sim import daily_r

Y = importlib.import_module("13_ytc_book")
SPLIT_MS = Y.SPLIT_MS


def features(S):
    con = market()
    fr = pd.read_sql_query("SELECT instrument_id, funding_time, rate FROM funding_rates", con)
    fr["rate"] = fr.rate.astype(float)
    rows = []
    for inst, s in S.items():
        f = fr[fr.instrument_id == inst].sort_values("funding_time")
        if f.empty:
            continue
        t = f.funding_time.to_numpy()
        cs = np.r_[0, np.cumsum(f.rate.to_numpy())]
        ct = s.ct
        hi = np.searchsorted(t, ct, "right")
        lo = np.searchsorted(t, ct - 3 * DAY, "right")
        f3d = cs[hi] - cs[lo]
        n = len(ct)
        for h in (1, 3, 7):
            fw = np.full(n, np.nan)
            ok = np.arange(n) + h <= s.last
            idx = np.where(ok)[0]
            fw[idx] = (s.c[idx + h] - s.o[np.minimum(idx + 1, s.last)]) / s.atr[idx]
            rows_h = fw
            if h == 1:
                f1 = rows_h
            elif h == 3:
                f3 = rows_h
            else:
                f7 = rows_h
        valid = (ct >= FROM_MS) & (ct <= TO_MS) & (s.atr > 0) & (hi - lo > 0)
        rows.append(pd.DataFrame({"instrument": inst, "k": np.arange(n), "t": ct, "day": ct // DAY, "f3d": f3d,
                                  "fw1": f1, "fw3": f3, "fw7": f7})[valid])
    D = pd.concat(rows, ignore_index=True)
    D["pct"] = D.groupby("day").f3d.rank(pct=True)
    D["n_day"] = D.groupby("day").f3d.transform("size")
    D = D[D.n_day >= 10]
    for h in (1, 3, 7):
        D[f"xs{h}"] = D[f"fw{h}"] - D.groupby("day")[f"fw{h}"].transform("mean")
    D["decile"] = np.minimum((D.pct * 10).astype(int), 9) + 1
    D["period"] = np.where(D.t < SPLIT_MS, "2021-23", "2024-26")
    return D


def main():
    S = pickle.loads((OUT / "series_trend.pkl").read_bytes())
    closes = {k: (v.d_ct, v.d_c) for k, v in S.items()}
    D = features(S)
    D.to_parquet(OUT / "funding_features.parquet")
    pd.set_option("display.width", 250)

    # ---- A: deciles
    A = D.groupby(["period", "decile"]).agg(n=("f3d", "size"), f3d_median_pct=("f3d", lambda x: x.median() * 100),
                                            fw1=("fw1", "mean"), fw3=("fw3", "mean"), fw7=("fw7", "mean"),
                                            xs1=("xs1", "mean"), xs3=("xs3", "mean"), xs7=("xs7", "mean")).reset_index()
    neg = D[D.f3d < 0].groupby("period").agg(n=("f3d", "size"), fw3=("fw3", "mean"), xs3=("xs3", "mean")).reset_index()
    neg["decile"] = "f3d<0"
    A = pd.concat([A, neg], ignore_index=True)
    A.to_csv(TABLES / "funding_deciles.csv", index=False, float_format="%.4f")
    print(A.round(4).to_string(), flush=True)

    # ---- B: trend filter
    tr = pd.read_parquet(OUT / "trades_enriched.parquet")
    tr = tr[tr.family == "trend"].copy()
    key = D.set_index(["instrument", "t"]).pct
    tr["fpct"] = [key.get((i, int(t)), np.nan) for i, t in zip(tr.instrument, tr.signal_at_ms)]
    tr["fbucket"] = pd.cut(tr.fpct, [0, 1 / 3, 2 / 3, 1.0001], labels=["low funding", "mid", "high funding"])
    B = tr.groupby(["side", "fbucket"], observed=True).agg(n=("net_r", "size"), mean=("net_r", "mean"),
                                                         sum=("net_r", "sum")).reset_index()
    B.to_csv(TABLES / "funding_trend_filter.csv", index=False, float_format="%.4f")
    print(B.round(3).to_string(), flush=True)

    # ---- C: fade-the-crowd stream
    rows = []
    for r in D[((D.decile == 10) & (D.f3d > 0)) | ((D.decile == 1) & (D.f3d < 0))].itertuples():
        s = S[r.instrument]
        k = int(r.k)
        e = k + 1
        if e > s.last or s.ot[e] != s.ct[k] + 1:
            continue
        sg = -1.0 if r.decile == 10 else 1.0
        px = s.o[e]
        t = Y.manage(s, e, None, px, px - sg * 3 * s.atr[k], sg, None, None, False, None, False, TO_MS, max_bars=3)
        if t is None:
            continue
        rows.append({**t, "instrument": r.instrument, "setup": "fade", "signal_at": int(r.t), "decile": r.decile})
    C = pd.DataFrame(rows)
    out = []
    trend_tr = Y.portfolio(pd.read_parquet(OUT / "ytc_trades.parquet").query("setup == 'breakout'"))
    tdr = daily_r(trend_tr, closes, FROM_MS, TO_MS)
    for K in (None, 4):
        for sd in ([None] if K is None else range(10)):
            pt = Y.portfolio(C, K, sd)
            cdr = daily_r(pt, closes, FROM_MS, TO_MS)
            corr = float(np.corrcoef(cdr, tdr)[0, 1])
            for per, lo, hi in (("all", FROM_MS, TO_MS), ("2021-23", FROM_MS, SPLIT_MS - 1), ("2024-26", SPLIT_MS, TO_MS)):
                st = Y.stats(pt, closes, 18, lo, hi)
                for side in ("long", "short"):
                    x = pt[(pt.side == side) & (pt.opened_at >= lo) & (pt.opened_at <= hi)].net_r
                    st[f"{side}_n"], st[f"{side}_mean"] = len(x), x.mean()
                out.append({"K": K or 0, "seed": -1 if sd is None else sd, "period": per, "corr_trend": corr, **st})
    R = pd.DataFrame(out).groupby(["K", "period"]).median(numeric_only=True).reset_index()
    R.to_csv(TABLES / "funding_stream.csv", index=False, float_format="%.4f")
    print(R[["K", "period", "n", "mean", "t", "gross", "cost", "long_n", "long_mean", "short_n", "short_mean",
             "sr_annual", "dsr", "corr_trend"]].round(3).to_string(), flush=True)


if __name__ == "__main__":
    main()
