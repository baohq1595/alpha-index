"""Limit-order ("wholesale") entries for trend@1.0.0's own signals: an execution change, the signals stay the same.
Research only, nothing registered. Read-only on market.db and the trend backtest.

Every trend@1.0.0 signal (daily close beyond the previous 50-day channel) is traded six ways, fixed before any run:
  market         the runner: market at the next open (taker 0.05% + 7 bps slippage);
  lim_0.25_1d    buy limit at signal close - 0.25 ATR(20), valid 24 h, skipped if not filled;
  lim_0.5_1d     the same at 0.5 ATR;
  lim_1.0_1d     the same at 1.0 ATR;
  lim_level_3d   buy limit at the broken channel level (the book's breakout pullback to the old resistance), 72 h;
  lim_0.5_1d_mkt limit at 0.5 ATR for 24 h, else market at the next daily open (chase once).
Shorts mirror. Fill model (conservative): a resting limit fills only when a 1h bar trades 5 bps THROUGH it (a touch is
not a fill); a 1h bar that opens through the limit fills at that open. Limit fills pay the maker fee (0.02%) and no
slippage. Stop 3 ATR(20, signal close) from the fill, trail 3 ATR from the best close, as trend@1.0.0. In the fill
hour the stop counts only if the hour closes beyond it.
Adverse selection: missed signals are scored with their market-entry outcome, so the table shows what the misses
would have made.
Portfolios: one position per coin, fill order; plain, and crowded gate + heat cap K = 4 (median of 20 tie-break
orders). DSR n_trials = 12 (section 12) + 5 new variants = 17.
Writes tables/limit_entries.csv, tables/limit_entries_portfolio.csv.
"""
from __future__ import annotations

import importlib
import json
import pickle
import sqlite3

import numpy as np
import pandas as pd

from common import BT, DAY, FROM_MS, OUT, RUNS, TABLES, TO_MS
from sim import Series

Y = importlib.import_module("13_ytc_book")
HOUR = 3_600_000
THROUGH = 0.0005
SPLIT_MS = Y.SPLIT_MS


def limit_fill(s: Series, start_ms: int, end_ms: int, lim: float, sg: float):
    """first 1h bar in [start, end) that trades through the limit: (fill price, 1h index) or None"""
    a = np.searchsorted(s.p_ot, start_ms, "left")
    b = np.searchsorted(s.p_ot, end_ms, "left")
    for j in range(a, b):
        if (s.p_o[j] <= lim) if sg > 0 else (s.p_o[j] >= lim):
            return s.p_o[j], j
        if (s.p_l[j] <= lim * (1 - THROUGH)) if sg > 0 else (s.p_h[j] >= lim * (1 + THROUGH)):
            return lim, j
    return None


def day_of(s: Series, t_ms: int) -> int:
    return int(np.searchsorted(s.ot, t_ms, "right") - 1)


def trade(s: Series, k: int, sg: float, variant: str, level: float):
    a = s.atr[k]
    e = k + 1
    if e > s.last or not a > 0 or s.ot[e] != s.ct[k] + 1:
        return None
    t0 = int(s.ct[k]) + 1
    if variant == "market":
        px = s.o[e]
        return Y.manage(s, e, None, px, px - sg * 3 * a, sg, None, None, True, None, False, TO_MS)
    if variant.startswith("lim_level"):
        lim, hours = level, 72
    else:
        x = float(variant.split("_")[1])
        lim, hours = s.c[k] - sg * x * a, 24
    f = limit_fill(s, t0, t0 + hours * HOUR, lim, sg)
    if f is None:
        if variant.endswith("_mkt"):
            d = day_of(s, t0 + hours * HOUR)
            if d > s.last or d < 0 or s.ot[d] < t0 + hours * HOUR - 1:
                return None
            px = s.o[d]
            t = Y.manage(s, d, None, px, px - sg * 3 * a, sg, None, None, True, None, False, TO_MS)
            return {**t, "filled": "chased"} if t else None
        return {"filled": "missed"}
    px, j = f
    d = day_of(s, int(s.p_ot[j]))
    t = Y.manage(s, d, j, px, px - sg * 3 * a, sg, None, None, True, None, True, TO_MS, entry_maker=True)
    return {**t, "filled": "limit"} if t else None


def main():
    S = pickle.loads((OUT / "series_trend.pkl").read_bytes())
    closes = {k: (v.d_ct, v.d_c) for k, v in S.items()}
    mk = pd.read_parquet(OUT / "market_daily.parquet")
    breadth = mk["breadth200"].to_dict()
    bt = sqlite3.connect(f"file:{BT / RUNS['trend'] / 'backtest.db'}?mode=ro", uri=True)
    sig = pd.read_sql_query("SELECT symbol, side, bar_close_time, payload_json FROM signals ORDER BY bar_close_time", bt)
    f = pd.json_normalize(sig.payload_json.map(lambda x: json.loads(x)["features"]))
    sig = pd.concat([sig.drop(columns="payload_json"), f], axis=1)
    V = ["market", "lim_0.25_1d", "lim_0.5_1d", "lim_1.0_1d", "lim_level_3d", "lim_0.5_1d_mkt"]
    rows = []
    for r in sig.itertuples():
        s = S.get(r.symbol)
        k = s.by_close.get(int(r.bar_close_time)) if s else None
        if k is None or not (FROM_MS <= r.bar_close_time <= TO_MS):
            continue
        sg = 1.0 if r.side == "long" else -1.0
        lvl = r.channelHigh if sg > 0 else r.channelLow
        base = {"instrument": r.symbol, "signal_at": int(r.bar_close_time), "side": r.side,
                "crowded_long": bool(r.side == "long" and breadth.get(int(r.bar_close_time // DAY), 0) > 0.6),
                "lim_dist_level_atr": sg * (s.c[k] - lvl) / s.atr[k]}
        for v in V:
            t = trade(s, k, sg, v, lvl)
            if t is None:
                continue
            rows.append({**base, "variant": v, **({"filled": "market"} if v == "market" else {}), **t})
    T = pd.DataFrame(rows)
    T.to_parquet(OUT / "limit_entries_trades.parquet")

    # signal level: fill rate and adverse selection (what the missed signals made with a market entry)
    mkt = T[T.variant == "market"].set_index(["instrument", "signal_at"]).net_r.rename("mkt_r")
    T = T.join(mkt, on=["instrument", "signal_at"])
    sigtab = []
    for v, d in T.groupby("variant"):
        filled = d[d.filled != "missed"]
        sigtab.append(dict(variant=v, signals=len(d), fill_rate=(d.filled == "limit").mean() if v != "market" else 1.0,
                           chased=(d.filled == "chased").mean(), r_filled=filled.net_r.mean(),
                           mkt_r_of_filled=filled.mkt_r.mean(), mkt_r_of_missed=d[d.filled == "missed"].mkt_r.mean(),
                           cost_r=(filled.fee_r + filled.slip_r).mean(), gross_r=filled.gross_r.mean()))
    ST = pd.DataFrame(sigtab)
    ST.to_csv(TABLES / "limit_entries.csv", index=False, float_format="%.4f")
    pd.set_option("display.width", 250)
    print(ST.round(3).to_string(), flush=True)

    # portfolios
    P = T[T.filled != "missed"].copy()
    P["setup"] = P.variant
    P["opened_at"] = P.opened_at.astype("int64")
    P["exit_at"] = P.exit_at.astype("int64")
    N = 17
    out = []
    for v in V:
        for gated, K in ((False, None), (True, 4)):
            d = P[(P.variant == v) & ~(P.crowded_long & gated)]
            res = []
            for sd in ([None] if K is None else range(20)):
                pt = Y.portfolio(d, K, sd)
                for per, lo, hi in (("all", FROM_MS, TO_MS), ("2021-23", FROM_MS, SPLIT_MS - 1), ("2024-26", SPLIT_MS, TO_MS)):
                    res.append({"variant": v, "crowded+K4": gated, "period": per, **Y.stats(pt, closes, N, lo, hi)})
            agg = pd.DataFrame(res).groupby(["variant", "crowded+K4", "period"]).median(numeric_only=True).reset_index()
            out.append(agg)
            print(agg[["variant", "crowded+K4", "period", "n", "sum_net", "mean", "cost", "sr_annual", "dsr"]].round(3).to_string(header=False), flush=True)
    PT = pd.concat(out, ignore_index=True)
    PT.to_csv(TABLES / "limit_entries_portfolio.csv", index=False, float_format="%.4f")


if __name__ == "__main__":
    main()
