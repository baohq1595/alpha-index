"""E033 research check: the retail crowd (all-account long/short z) caught by a close beyond the prior 3 days' extreme
(pre-registered in knowledge/price-action/wiki/exp-033-retail-crowd-break.md before this script ran).

Signals (1d, top-30 coins of fg oi_daily): z at close q-1 <= -1 and close_q > max(high q-3..q-1) -> long;
z >= +1 and close_q < min(low q-3..q-1) -> short.
Comparators: plain 3-day break where z is known (5 placebo repeats); the paper family's entries (z <= -1 at the close,
long next open), same engine. Trades: edgecheck (next open, 3 ATR(20) stop, exit at the 7th close, one per coin).
Run: ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e033_retail_trap.py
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

EID = os.environ.get("EID", "E033")
N_TRIALS = int(os.environ.get("N_TRIALS", 26))  # retail_ls line: 4 before + 22
EXIT = Exit(stop=3.0, trail=None, max_bars=7)
WINDOW = 3


def build(D: pd.DataFrame, mode: str = "trap") -> pd.DataFrame:
    ev = []
    for sym, g in D.groupby("symbol"):
        g = g.sort_values("close_time").reset_index(drop=True)
        h, l, c, z, ct = (g[k].to_numpy() for k in ("high", "low", "close", "gls_z", "close_time"))
        inst = "binance-usdm:" + sym
        for q in range(WINDOW + 1, len(g)):
            if mode == "retail_ls":  # the paper family: z at the close q itself, long next open
                if z[q] <= -1:
                    ev.append((inst, int(ct[q]), "long", z[q]))
                continue
            if not np.isfinite(z[q - 1]):
                continue
            up, dn = c[q] > h[q - WINDOW:q].max(), c[q] < l[q - WINDOW:q].min()
            if mode == "plain":
                if up or dn:
                    ev.append((inst, int(ct[q]), "long" if up else "short", z[q - 1]))
            elif up and z[q - 1] <= -1:
                ev.append((inst, int(ct[q]), "long", z[q - 1]))
            elif dn and z[q - 1] >= 1:
                ev.append((inst, int(ct[q]), "short", z[q - 1]))
    return pd.DataFrame(ev, columns=["instrument", "bar_close_time", "side", "gls_z"])


def overlap(T: pd.DataFrame, P: pd.DataFrame) -> float:
    """share of T's trades that open while P already holds the same coin"""
    hit = 0
    for inst, g in T.groupby("instrument"):
        p = P[P.instrument == inst]
        for o in g.opened_at:
            hit += bool(((p.opened_at <= o) & (p.exit_at > o)).any())
    return hit / max(len(T), 1)


def signals_and_features(con, D: pd.DataFrame):
    f = pd.read_parquet(ctx.FG / "funding_features.parquet")
    S = build(D)
    F = ctx.features(S, con, sorted(f.instrument.unique()))
    key = list(zip(F.instrument, F.bar_close_time))
    fu = f.set_index(["instrument", "t"]).pct
    pct = pd.Series([fu.get(k, np.nan) for k in key], index=F.index)
    pays = ((F.side == "long") & (pct <= 1 / 3)) | ((F.side == "short") & (pct > 2 / 3))
    F["funding_trapped"] = np.where(pct.isna(), None, np.where(pays, "yes", "no"))
    oc = D.assign(instrument="binance-usdm:" + D.symbol).set_index(["instrument", "close_time"]).oi_chg3
    F["oi_chg3"] = [oc.get(k, np.nan) for k in key]
    F["gls_z"] = S.gls_z.to_numpy()
    return S, F


def main():
    D = pd.read_parquet(ctx.FG / "oi_daily.parquet")
    con = sqlite3.connect(f"file:{ctx.MARKET_DB}?mode=ro", uri=True)
    S, F = signals_and_features(con, D)
    F.to_parquet(ctx.OUT / f"{EID}_features.parquet")
    print(f"{EID}: {len(S)} signals {S.side.value_counts().to_dict()}, {S.instrument.nunique()} coins", flush=True)
    split = int(S.bar_close_time.min() + (S.bar_close_time.max() - S.bar_close_time.min()) // 2)
    cols = ["instrument", "bar_close_time", "side"]
    res = check(S[cols], "1d", "atr20", EXIT, ctx.OUT / f"{EID}.json", split_ms=split)
    R = pd.read_parquet(ctx.OUT / f"{EID}.trades.parquet")
    closes = ctx.daily_closes(con, sorted(set(R.instrument)))
    cap, rel = ctx.capped(R, closes, split, N_TRIALS)

    C = build(D, "plain")
    cp = check(C[cols], "1d", "atr20", EXIT, ctx.OUT / f"{EID}_plain.json", placebo_repeats=5, split_ms=split)
    beats_plain = bool(res["edge_first_half"] > cp["edge_first_half"] and res["edge_second_half"] > cp["edge_second_half"])

    P = build(D, "retail_ls")
    pr = check(P[cols], "1d", "atr20", EXIT, ctx.OUT / f"{EID}_retail_ls.json", split_ms=split)
    RP = pd.read_parquet(ctx.OUT / f"{EID}_retail_ls.trades.parquet")
    cap_p, _ = ctx.capped(RP, ctx.daily_closes(con, sorted(set(RP.instrument))), split, N_TRIALS)
    L = R[R.side == "long"]
    cap_l, _ = ctx.capped(L, ctx.daily_closes(con, sorted(set(L.instrument))), split, N_TRIALS)
    lh1, lh2 = L[L.signal_at <= split].net_r.mean(), L[L.signal_at > split].net_r.mean()
    desk = bool(lh1 > pr["first_half"] and lh2 > pr["second_half"] and cap_l["sr_annual"] > cap_p["sr_annual"])

    res.update({
        "plain_n": cp["n"], "plain_net_r": cp["net_r"], "plain_edge_first_half": cp["edge_first_half"],
        "plain_edge_second_half": cp["edge_second_half"], "beats_plain_break": beats_plain,
        "retail_ls_n": pr["n"], "retail_ls_net_r": pr["net_r"], "retail_ls_first_half": pr["first_half"],
        "retail_ls_second_half": pr["second_half"], "retail_ls_edge": pr["edge_vs_placebo"], "retail_ls_capped": cap_p,
        "trap_long_n": int(len(L)), "trap_long_net_r": float(L.net_r.mean()), "trap_long_first_half": float(lh1),
        "trap_long_second_half": float(lh2), "trap_long_capped": cap_l, "desk_test_longs_replace_retail_ls": desk,
        "trap_long_overlap_with_retail_ls": overlap(L, RP),
        "advance": bool(res["advance"] and beats_plain),
        "advance_rule": res["advance_rule"] + "; and edge over the placebo above the plain 3-day break's in both halves",
        "capped": cap, "relaxed_sr_annual": float(rel["sr_annual"]), "relaxed_dsr": float(rel["dsr"]),
        "market_db": str(ctx.MARKET_DB)})
    (ctx.OUT / f"{EID}.json").write_text(json.dumps(res, indent=1, default=float))
    print(json.dumps({k: v for k, v in res.items() if k not in ("by_year", "exit", "skipped_instruments")}, indent=1, default=float))


if __name__ == "__main__":
    main()
