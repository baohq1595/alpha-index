"""E036 research check: aggressive takers caught by a close beyond the far side of their 3-day window
(pre-registered in knowledge/price-action/wiki/exp-036-taker-crowd-break.md before this script ran).

Signals (1d, perp_core members by fg funding_features): s3 = taker-buy quote / quote volume over bars q-3..q-1, z against
its own 90 values ending q-1. z >= +1 and close_q < min(low q-3..q-1) -> short; z <= -1 and close_q > max(high) -> long.
Comparator: the plain 3-day break on the same coin-days (5 placebo repeats). Overlap with E033's signals reported.
Trades: edgecheck (next open, 3 ATR(20) stop, exit at the 7th close, one per coin), then the capped replica.
Run: ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e036_taker_trap.py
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

EID = os.environ.get("EID", "E036")
N_TRIALS = int(os.environ.get("N_TRIALS", 23))
EXIT = Exit(stop=3.0, trail=None, max_bars=7)
WINDOW, Z_DAYS = 3, 90


def build(f: pd.DataFrame, con, plain: bool = False) -> pd.DataFrame:
    member = set(zip(f.instrument, f.t))
    ev = []
    for inst in sorted(f.instrument.unique()):
        b = ctx.candles(con, inst, "1d", "open_time, close_time, high, low, close, quote_volume, taker_buy_quote")
        if len(b) < Z_DAYS + WINDOW:
            continue
        qv, tb = b.quote_volume.astype(float), b.taker_buy_quote.astype(float)
        s3 = tb.rolling(WINDOW).sum() / qv.rolling(WINDOW).sum()
        Z = ((s3 - s3.rolling(Z_DAYS).mean()) / s3.rolling(Z_DAYS).std()).to_numpy()
        h, l, c, ct = (b[k].astype(float).to_numpy() if k != "close_time" else b[k].to_numpy() for k in ("high", "low", "close", "close_time"))
        for q in range(WINDOW + 1, len(b)):
            if not np.isfinite(Z[q - 1]) or (inst, int(ct[q - 1])) not in member:
                continue
            up, dn = c[q] > h[q - WINDOW:q].max(), c[q] < l[q - WINDOW:q].min()
            if plain:
                if up or dn:
                    ev.append((inst, int(ct[q]), "long" if up else "short", Z[q - 1]))
            elif dn and Z[q - 1] >= 1:
                ev.append((inst, int(ct[q]), "short", Z[q - 1]))
            elif up and Z[q - 1] <= -1:
                ev.append((inst, int(ct[q]), "long", Z[q - 1]))
    return pd.DataFrame(ev, columns=["instrument", "bar_close_time", "side", "taker_z"])


def signals_and_features(con):
    f = pd.read_parquet(ctx.FG / "funding_features.parquet")
    S = build(f, con)
    F = ctx.features(S, con, sorted(f.instrument.unique()))
    key = list(zip(F.instrument, F.bar_close_time))
    fu = f.set_index(["instrument", "t"]).pct
    pct = pd.Series([fu.get(k, np.nan) for k in key], index=F.index)
    pays = ((F.side == "long") & (pct <= 1 / 3)) | ((F.side == "short") & (pct > 2 / 3))
    F["funding_trapped"] = np.where(pct.isna(), None, np.where(pays, "yes", "no"))
    F["taker_z"] = S.taker_z.to_numpy()
    return S, F, f


def main():
    con = sqlite3.connect(f"file:{ctx.MARKET_DB}?mode=ro", uri=True)
    S, F, f = signals_and_features(con)
    F.to_parquet(ctx.OUT / f"{EID}_features.parquet")
    print(f"{EID}: {len(S)} signals {S.side.value_counts().to_dict()}, {S.instrument.nunique()} coins", flush=True)
    split = int(S.bar_close_time.min() + (S.bar_close_time.max() - S.bar_close_time.min()) // 2)
    cols = ["instrument", "bar_close_time", "side"]
    res = check(S[cols], "1d", "atr20", EXIT, ctx.OUT / f"{EID}.json", split_ms=split)
    R = pd.read_parquet(ctx.OUT / f"{EID}.trades.parquet")
    cap, rel = ctx.capped(R, ctx.daily_closes(con, sorted(set(R.instrument))), split, N_TRIALS)

    C = build(f, con, plain=True)
    cp = check(C[cols], "1d", "atr20", EXIT, ctx.OUT / f"{EID}_plain.json", placebo_repeats=5, split_ms=split)
    beats = bool(res["edge_first_half"] > cp["edge_first_half"] and res["edge_second_half"] > cp["edge_second_half"])

    E33 = pd.read_parquet(ctx.OUT / "E033_features.parquet")[cols]
    top = set(E33.instrument)
    mine = S[S.instrument.isin(top) & (S.bar_close_time >= E33.bar_close_time.min())][cols]
    both = mine.merge(E33, on=cols)
    res.update({
        "plain_n": cp["n"], "plain_net_r": cp["net_r"], "plain_edge_first_half": cp["edge_first_half"],
        "plain_edge_second_half": cp["edge_second_half"], "beats_plain_break": beats,
        "overlap_e033": {"top30_signals": int(len(mine)), "e033_signals": int(len(E33)), "shared": int(len(both)),
                         "share_of_mine": float(len(both) / max(len(mine), 1)), "share_of_e033": float(len(both) / max(len(E33), 1))},
        "advance": bool(res["advance"] and beats),
        "advance_rule": res["advance_rule"] + "; and edge over the placebo above the plain 3-day break's in both halves",
        "capped": cap, "relaxed_sr_annual": float(rel["sr_annual"]), "relaxed_dsr": float(rel["dsr"]),
        "market_db": str(ctx.MARKET_DB)})
    (ctx.OUT / f"{EID}.json").write_text(json.dumps(res, indent=1, default=float))
    print(json.dumps({k: v for k, v in res.items() if k not in ("by_year", "exit", "skipped_instruments")}, indent=1, default=float))


if __name__ == "__main__":
    main()
