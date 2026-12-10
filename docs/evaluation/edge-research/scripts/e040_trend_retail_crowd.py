"""E040 research check: trend@1.2.0 without retail-crowded breakouts (pre-registered in
knowledge/price-action/wiki/exp-040-trend-no-retail-crowd.md before this script ran).

Re-trades trend@1.2.0's stored signals (research runner backtest.db) with the family's exits (3 ATR(20) stop, 3 ATR(20)
trail) through edgecheck, three ways on one half split: all signals (base), kept (no retail crowd) and dropped (the
crowded signals alone). Crowded: fg oi_daily gls_z (90-day z of the all-account long/short ratio) at the close before
the signal bar is >= +1 for a long, <= -1 for a short; no z = kept.
Pass: dropped net < 0 in both halves and kept net > base net in both halves. Capped replica on the kept trades.
Run: ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e040_trend_retail_crowd.py
"""
from __future__ import annotations

import json
import os
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import ctx  # noqa: E402  (sets the snapshot path first)
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from edgecheck import Exit, check  # noqa: E402

EID = os.environ.get("EID", "E040")
N_TRIALS = int(os.environ.get("N_TRIALS", 23))  # trend line: 22 before + 1
RUN = ctx.ROOT / "data" / "research" / "backtests" / "trend_1.2.0_2021-03-01_2026-12-04_2026-12-09T135605"
EXIT = Exit(stop=3.0, trail=3.0)
Z = 1.0
DAY = 86_400_000


def signals() -> pd.DataFrame:
    con = sqlite3.connect(f"file:{RUN / 'backtest.db'}?mode=ro", uri=True)
    sg = pd.read_sql_query("SELECT symbol, bar_close_time, side FROM signals ORDER BY bar_close_time", con)
    sg["instrument"] = sg.symbol.where(sg.symbol.str.contains(":"), "binance-usdm:" + sg.symbol)
    return sg[["instrument", "bar_close_time", "side"]].reset_index(drop=True)


def crowd(S: pd.DataFrame) -> pd.DataFrame:
    D = pd.read_parquet(ctx.FG / "oi_daily.parquet")
    z = D.assign(instrument="binance-usdm:" + D.symbol).set_index(["instrument", "close_time"]).gls_z.dropna()
    z = z[~z.index.duplicated(keep="last")]
    F = S.copy()
    F["z_prev"] = [z.get((i, int(t) - DAY), np.nan) for i, t in zip(F.instrument, F.bar_close_time)]
    zs = F.z_prev * np.where(F.side == "long", 1, -1)
    F["rel"] = np.where(zs.isna(), "none", np.where(zs >= Z, "crowded_with", np.where(zs <= -Z, "crowded_against", "neutral")))
    F["crowded"] = F.rel == "crowded_with"
    return F


def main():
    con = sqlite3.connect(f"file:{ctx.MARKET_DB}?mode=ro", uri=True)
    S = signals()
    F = crowd(S)
    F.to_parquet(ctx.OUT / f"{EID}_features.parquet")
    drop = F.crowded.to_numpy()
    print(f"{EID}: {len(S)} signals, z known {int(F.z_prev.notna().sum())}, crowded {int(drop.sum())} "
          f"({F[F.crowded].side.value_counts().to_dict()}), against {int((F.rel == 'crowded_against').sum())}", flush=True)
    split = int(S.bar_close_time.min() + (S.bar_close_time.max() - S.bar_close_time.min()) // 2)
    res = {name: check(df, "1d", "atr20", EXIT, ctx.OUT / f"{EID}_{name}.json", split_ms=split)
           for name, df in (("base", S), ("kept", S[~drop]), ("dropped", S[drop]))}
    k, b, d = res["kept"], res["base"], res["dropped"]
    passed = bool(d["first_half"] < 0 and d["second_half"] < 0 and k["first_half"] > b["first_half"] and k["second_half"] > b["second_half"])
    R = pd.read_parquet(ctx.OUT / f"{EID}_kept.trades.parquet")
    cap, rel = ctx.capped(R, ctx.daily_closes(con, sorted(set(R.instrument))), split, N_TRIALS)
    Rb = pd.read_parquet(ctx.OUT / f"{EID}_base.trades.parquet")
    cap_base, _ = ctx.capped(Rb, ctx.daily_closes(con, sorted(set(Rb.instrument))), split, N_TRIALS)
    mirror = check(S[(F.rel == "crowded_against").to_numpy()], "1d", "atr20", EXIT, ctx.OUT / f"{EID}_against.json", split_ms=split)
    Rd = pd.read_parquet(ctx.OUT / f"{EID}_dropped.trades.parquet")
    by_side = {s: {"n": int(len(g)), "net_r": float(g.net_r.mean()),
                   "first_half": float(g[g.signal_at <= split].net_r.mean()), "second_half": float(g[g.signal_at > split].net_r.mean())}
               for s, g in Rd.groupby("side")} if len(Rd) else {}
    k.update({"base_net_r": b["net_r"], "base_first_half": b["first_half"], "base_second_half": b["second_half"],
              "dropped_n": d["n"], "dropped_net_r": d["net_r"], "dropped_first_half": d["first_half"],
              "dropped_second_half": d["second_half"], "dropped_t": d["t"], "dropped_by_side": by_side,
              "filter": "no retail crowd on the trade's side: gls_z at the previous close >= +1 (long) / <= -1 (short)",
              "advance": passed and d["n"] >= 50,
              "advance_rule": "pre-registered: dropped net < 0 in both halves and kept net > base net in both halves; under 50 dropped = too few",
              "capped": cap, "capped_base": cap_base,
              "against": {k2: mirror[k2] for k2 in ("n", "net_r", "first_half", "second_half", "t")}, "relaxed_sr_annual": float(rel["sr_annual"]), "relaxed_dsr": float(rel["dsr"]),
              "market_db": str(ctx.MARKET_DB), "run": str(RUN)})
    (ctx.OUT / f"{EID}.json").write_text(json.dumps(k, indent=1, default=float))
    (ctx.OUT / f"{EID}.trades.parquet").write_bytes((ctx.OUT / f"{EID}_kept.trades.parquet").read_bytes())
    for name, x in res.items():
        print(f"{name:8} n {x['n']:4}  net {x['net_r']:+.3f} (t {x['t']:+.2f})  halves {x['first_half']:+.3f} / {x['second_half']:+.3f}  "
              f"edge vs placebo {x['edge_vs_placebo']:+.3f}")
    print("dropped by side:", json.dumps(by_side, default=lambda v: round(v, 3)))
    print("against (description):", {k2: round(mirror[k2], 3) if isinstance(mirror[k2], float) else mirror[k2] for k2 in ("n", "net_r", "first_half", "second_half", "t")})
    print("base capped:", {kk: (round(v, 3) if isinstance(v, float) else v) for kk, v in cap_base.items()})
    print("pass:", passed, "| capped:", {kk: (round(v, 3) if isinstance(v, float) else v) for kk, v in cap.items()},
          "| relaxed SR", round(rel["sr_annual"], 2), "DSR", round(rel["dsr"], 3))


if __name__ == "__main__":
    main()
