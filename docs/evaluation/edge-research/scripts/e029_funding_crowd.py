"""E029 research check: the side paying the most funding, caught by a close beyond the prior 3 days' extreme
(pre-registered in knowledge/price-action/wiki/exp-029-funding-crowd-break.md before this script ran).

Signals (1d): crowd at close q-1 from fg funding_features (f3d = 72 h funding, pct = cross-sectional percentile):
  crowded longs pct >= 0.9 and f3d > 0 -> short when close_q < min(low q-3..q-1);
  crowded shorts pct <= 0.1 and f3d < 0 -> long when close_q > max(high q-3..q-1).
Comparator: the same price proof on every coin-day with known funding, no crowd condition (5 placebo repeats).
Trades: edgecheck (next open, 3 ATR(20) stop, exit at the 7th close, one position per coin), then the capped replica.
Rounds reuse this file with env: EID, VARIANT (see VARIANTS), N_TRIALS.
Run: ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e029_funding_crowd.py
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

EID = os.environ.get("EID", "E029")
VARIANT = os.environ.get("VARIANT", "base")
N_TRIALS = int(os.environ.get("N_TRIALS", 21))
EXIT = Exit(stop=3.0, trail=None, max_bars=7)
WINDOW = 3
HI, LO = 0.9, 0.1
# round variants: (frozen on their experiment pages before running); each returns True = keep the signal
VARIANTS: dict = {"base": None}


def build(f: pd.DataFrame, con, comparator: bool = False) -> pd.DataFrame:
    ev = []
    for inst, g in f.groupby("instrument"):
        b = ctx.candles(con, inst, "1d")
        if len(b) < WINDOW + 2:
            continue
        g = g.set_index("t")
        P = g.pct.reindex(b.close_time).to_numpy()
        F3 = g.f3d.reindex(b.close_time).to_numpy()
        h, l, c, ct = b.high.to_numpy(), b.low.to_numpy(), b.close.to_numpy(), b.close_time.to_numpy()
        for q in range(WINDOW + 1, len(b)):
            if not np.isfinite(P[q - 1]):
                continue
            up, dn = c[q] > h[q - WINDOW:q].max(), c[q] < l[q - WINDOW:q].min()
            if comparator:
                if up or dn:
                    ev.append((inst, int(ct[q]), "long" if up else "short", P[q - 1], F3[q - 1]))
                continue
            if dn and P[q - 1] >= HI and F3[q - 1] > 0:
                ev.append((inst, int(ct[q]), "short", P[q - 1], F3[q - 1]))
            elif up and P[q - 1] <= LO and F3[q - 1] < 0:
                ev.append((inst, int(ct[q]), "long", P[q - 1], F3[q - 1]))
    return pd.DataFrame(ev, columns=["instrument", "bar_close_time", "side", "fpct", "f3d"])


def main():
    f = pd.read_parquet(ctx.FG / "funding_features.parquet")
    con = sqlite3.connect(f"file:{ctx.MARKET_DB}?mode=ro", uri=True)
    S = build(f, con)
    F = ctx.features(S, con, sorted(f.instrument.unique()))
    F["fpct"], F["f3d"] = S.fpct.to_numpy(), S.f3d.to_numpy()
    keep = VARIANTS[VARIANT](F) if VARIANTS.get(VARIANT) else np.ones(len(S), bool)
    S, F = S[keep].reset_index(drop=True), F[keep].reset_index(drop=True)
    F.to_parquet(ctx.OUT / f"{EID}_features.parquet")
    print(f"{EID} ({VARIANT}): {len(S)} signals {S.side.value_counts().to_dict()}, {S.instrument.nunique()} coins", flush=True)
    split = int(S.bar_close_time.min() + (S.bar_close_time.max() - S.bar_close_time.min()) // 2)
    res = check(S[["instrument", "bar_close_time", "side"]], "1d", "atr20", EXIT, ctx.OUT / f"{EID}.json", split_ms=split)
    if EID == "E029":  # the pre-registered comparator, once
        C = build(f, con, comparator=True)
        cr = check(C[["instrument", "bar_close_time", "side"]], "1d", "atr20", EXIT, ctx.OUT / "E029_comparator.json",
                   placebo_repeats=5, split_ms=split)
        crowd_better = bool(res["edge_first_half"] > cr["edge_first_half"] and res["edge_second_half"] > cr["edge_second_half"])
        res.update({"comparator_n": cr["n"], "comparator_net_r": cr["net_r"], "comparator_gross_r": cr["gross_r"],
                    "comparator_edge": cr["edge_vs_placebo"], "comparator_edge_first_half": cr["edge_first_half"],
                    "comparator_edge_second_half": cr["edge_second_half"], "comparator_first_half": cr["first_half"],
                    "comparator_second_half": cr["second_half"], "crowd_beats_comparator": crowd_better,
                    "advance": bool(res["advance"] and crowd_better),
                    "advance_rule": res["advance_rule"] + "; and edge over the placebo above the comparator's in both halves"})
    R = pd.read_parquet(ctx.OUT / f"{EID}.trades.parquet")
    cap, rel = ctx.capped(R, ctx.daily_closes(con, R.instrument.unique()), split, N_TRIALS)
    res.update({"capped": cap, "relaxed_sr_annual": float(rel["sr_annual"]), "relaxed_dsr": float(rel["dsr"]),
                "variant": VARIANT, "market_db": str(ctx.MARKET_DB)})
    (ctx.OUT / f"{EID}.json").write_text(json.dumps(res, indent=1, default=float))
    print(json.dumps({k: v for k, v in res.items() if k not in ("by_year", "exit")}, indent=1, default=float))


if __name__ == "__main__":
    main()
