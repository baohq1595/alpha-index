"""E041 research check: trend@1.2.0 without breakouts after a falling projection (pre-registered in
knowledge/price-action/wiki/exp-041-trend-no-falling-projection.md before this script ran).

Re-trades trend@1.2.0's stored signals (research runner backtest.db) with the family's exits (3 ATR(20) stop, 3 ATR(20)
trail) through edgecheck, three ways on one half split: all signals (base), kept and dropped (falling projection).
Swings: fg script 13's 2-bar pivots, known 2 bars late; made alternating (of two same-type pivots in a row keep the more
extreme, the earlier on a tie; a bar that is both a swing high and low adds the high first). Projection of an
up-extension L -> H with previous high H0: (H - H0) / (H - L); mirror for down. Drop when p1 > 0 and p2 < 0.8 p1 for
the last two completed extensions in the trade's direction; otherwise (or unknown) keep.
Pass: dropped net < 0 in both halves and kept net > base net in both halves. Capped replica on the kept trades.
Run: ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e041_trend_projection.py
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
from types import SimpleNamespace  # noqa: E402
import pandas as pd  # noqa: E402
from edgecheck import Exit, check  # noqa: E402

EID = os.environ.get("EID", "E041")
N_TRIALS = int(os.environ.get("N_TRIALS", 24))  # trend line: 23 before + 1
RUN = ctx.ROOT / "data" / "research" / "backtests" / "trend_1.2.0_2021-03-01_2026-12-04_2026-12-09T135605"
EXIT = Exit(stop=3.0, trail=3.0)
BAND = 0.8


def signals() -> pd.DataFrame:
    con = sqlite3.connect(f"file:{RUN / 'backtest.db'}?mode=ro", uri=True)
    sg = pd.read_sql_query("SELECT symbol, bar_close_time, side FROM signals ORDER BY bar_close_time", con)
    sg["instrument"] = sg.symbol.where(sg.symbol.str.contains(":"), "binance-usdm:" + sg.symbol)
    return sg[["instrument", "bar_close_time", "side"]].reset_index(drop=True)


def zigzag(sh, sl, upto: int) -> list:
    """alternating confirmed pivots (index, 'H'|'L', price) with index <= upto"""
    out = []
    for i in range(2, upto + 1):
        for typ, on, px in (("H", sh[0][i], sh[1][i]), ("L", sl[0][i], sl[1][i])):
            if not on:
                continue
            if out and out[-1][1] == typ:
                better = px > out[-1][2] if typ == "H" else px < out[-1][2]
                if better:
                    out[-1] = (i, typ, px)
            else:
                out.append((i, typ, px))
    return out


def projections(zz: list, side: str) -> list:
    """projection of each completed extension in the trade's direction, oldest first (NaN when the leg is not valid)"""
    end = "H" if side == "long" else "L"
    out = []
    for k in range(2, len(zz)):
        if zz[k][1] != end:
            continue
        p, p_start, p0 = zz[k][2], zz[k - 1][2], zz[k - 2][2]
        if side == "long":
            length, gain = p - p_start, p - p0
        else:
            length, gain = p_start - p, p0 - p
        out.append(gain / length if length > 0 else np.nan)
    return out


def projection_flags(S: pd.DataFrame, con) -> pd.DataFrame:
    F = S.copy()
    p1s, p2s = np.full(len(F), np.nan), np.full(len(F), np.nan)
    for inst, g in F.groupby("instrument"):
        b = ctx.candles(con, inst, "1d", "open_time, close_time, high, low, close")
        h, l = b.high.to_numpy(), b.low.to_numpy()
        sh, sl = ctx.ytc.swings(SimpleNamespace(h=h, l=l, c=b.close.to_numpy()))
        pos = {int(t): i for i, t in enumerate(b.close_time)}
        for row, t, side in zip(g.index, g.bar_close_time, g.side):
            q = pos.get(int(t))
            if q is None:
                continue
            pr = projections(zigzag((sh, h), (sl, l), q - 2), side)
            if len(pr) >= 2:
                p1s[row], p2s[row] = pr[-2], pr[-1]
    F["p1"], F["p2"] = p1s, p2s
    F["falling"] = (F.p1 > 0) & (F.p2 < BAND * F.p1)  # NaN compares False: kept
    return F


def main():
    con = sqlite3.connect(f"file:{ctx.MARKET_DB}?mode=ro", uri=True)
    S = signals()
    F = projection_flags(S, con)
    F.to_parquet(ctx.OUT / f"{EID}_features.parquet")
    drop = F.falling.to_numpy()
    print(f"{EID}: {len(S)} signals, projections known {int(F.p2.notna().sum())}, falling {int(drop.sum())} "
          f"({F[F.falling].side.value_counts().to_dict()}), p1 <= 0 {int((F.p1 <= 0).sum())}", flush=True)
    split = int(S.bar_close_time.min() + (S.bar_close_time.max() - S.bar_close_time.min()) // 2)
    res = {name: check(df, "1d", "atr20", EXIT, ctx.OUT / f"{EID}_{name}.json", split_ms=split)
           for name, df in (("base", S), ("kept", S[~drop]), ("dropped", S[drop]))}
    k, b, d = res["kept"], res["base"], res["dropped"]
    passed = bool(d["first_half"] < 0 and d["second_half"] < 0 and k["first_half"] > b["first_half"] and k["second_half"] > b["second_half"])
    R = pd.read_parquet(ctx.OUT / f"{EID}_kept.trades.parquet")
    cap, rel = ctx.capped(R, ctx.daily_closes(con, sorted(set(R.instrument))), split, N_TRIALS)
    Rb = pd.read_parquet(ctx.OUT / f"{EID}_base.trades.parquet")
    cap_base, _ = ctx.capped(Rb, ctx.daily_closes(con, sorted(set(Rb.instrument))), split, N_TRIALS)
    Rd = pd.read_parquet(ctx.OUT / f"{EID}_dropped.trades.parquet")
    by_side = {s: {"n": int(len(g)), "net_r": float(g.net_r.mean()),
                   "first_half": float(g[g.signal_at <= split].net_r.mean()), "second_half": float(g[g.signal_at > split].net_r.mean())}
               for s, g in Rd.groupby("side")} if len(Rd) else {}
    k.update({"base_net_r": b["net_r"], "base_first_half": b["first_half"], "base_second_half": b["second_half"],
              "dropped_n": d["n"], "dropped_net_r": d["net_r"], "dropped_first_half": d["first_half"],
              "dropped_second_half": d["second_half"], "dropped_t": d["t"], "dropped_by_side": by_side,
              "filter": "no falling projection: p1 > 0 and p2 < 0.8 p1 (last two completed extensions in the trade's direction)",
              "advance": passed and d["n"] >= 50,
              "advance_rule": "pre-registered: dropped net < 0 in both halves and kept net > base net in both halves; under 50 dropped = too few",
              "capped": cap, "capped_base": cap_base, "relaxed_sr_annual": float(rel["sr_annual"]), "relaxed_dsr": float(rel["dsr"]),
              "market_db": str(ctx.MARKET_DB), "run": str(RUN)})
    (ctx.OUT / f"{EID}.json").write_text(json.dumps(k, indent=1, default=float))
    (ctx.OUT / f"{EID}.trades.parquet").write_bytes((ctx.OUT / f"{EID}_kept.trades.parquet").read_bytes())
    for name, x in res.items():
        print(f"{name:8} n {x['n']:4}  net {x['net_r']:+.3f} (t {x['t']:+.2f})  halves {x['first_half']:+.3f} / {x['second_half']:+.3f}  "
              f"edge vs placebo {x['edge_vs_placebo']:+.3f}")
    print("dropped by side:", json.dumps(by_side, default=lambda v: round(v, 3)))
    print("base capped:", {kk: (round(v, 3) if isinstance(v, float) else v) for kk, v in cap_base.items()})
    print("pass:", passed, "| capped:", {kk: (round(v, 3) if isinstance(v, float) else v) for kk, v in cap.items()},
          "| relaxed SR", round(rel["sr_annual"], 2), "DSR", round(rel["dsr"], 3))


if __name__ == "__main__":
    main()
