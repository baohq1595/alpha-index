"""Independent cross-check of the worker's indicators with pandas-ta-classic (talib=False everywhere).

  uv run --project apps/analysis-worker python tools/ta-fixtures/crosscheck.py

pandas-ta-classic has no percent-rank function, so the two percentile features are checked against a plain
pandas definition (share of the previous 180 values strictly below the current one), which is TA-Lib's
PERCENTRANK definition; the inputs to the rank (ATR 14, Bollinger width) come from pandas-ta-classic.
"""
from __future__ import annotations

import json
import math
import sys
from typing import Any

import numpy as np
import pandas as pd
import pandas_ta_classic as ta

from fixturelib import SYMBOLS, load_bars_fixture

# Per-indicator tolerance, applied after warm-up (full 1,000-bar windows): |a-b| <= abs + rel*|b|.
# Recursive smoothers (EMA/RMA) differ only in their seed, which has decayed after 800+ bars; ADX's
# three nested Wilder averages and the percentiles (a rank flips when two values are within float noise)
# get a looser bound.
TOLERANCE: dict[str, tuple[float, float]] = {
    "ema20": (0, 1e-9), "ema50": (0, 1e-9), "ema200": (0, 1e-6),
    "ema20DistAtr": (1e-6, 1e-6), "ema50DistAtr": (1e-6, 1e-6), "ema200DistAtr": (1e-4, 1e-5),
    "ema50SlopePct": (1e-6, 1e-5),
    "adx14": (1e-4, 1e-6), "rsi14": (1e-6, 1e-8), "macdHist": (1e-6, 1e-6),
    "atr14": (0, 1e-8), "atr20": (0, 1e-8), "atrPct": (0, 1e-8),
    "atrPctile180": (0.6, 0), "bbWidthPctile": (0.6, 0),
    "donchHi20": (0, 0), "donchLo20": (0, 0), "donchHi50": (0, 0), "donchLo50": (0, 0),
    "donchPos20": (1e-9, 0), "donchPos50": (1e-9, 0),
    "volXAvg": (0, 1e-8), "vwap": (0, 1e-8), "vwapDistPct": (1e-7, 1e-6), "chgPct": (1e-9, 1e-8),
}


def frame_from_bars(bars: list[dict[str, Any]]) -> pd.DataFrame:
    df = pd.DataFrame({k: [float(b[k]) for b in bars] for k in ("open", "high", "low", "close", "volume")})
    df.index = pd.to_datetime([b["openTime"] for b in bars], unit="ms")
    return df


def rank_prev(s: pd.Series, n: int) -> float:
    x = s.to_numpy()
    if len(x) < n + 1 or np.isnan(x[-n - 1:]).any():
        return math.nan
    return float((x[-n - 1:-1] < x[-1]).sum()) / n * 100


def reference(bars: list[dict[str, Any]]) -> dict[str, float]:
    df = frame_from_bars(bars)
    h, l, c, v = df["high"], df["low"], df["close"], df["volume"]  # noqa: E741
    out: dict[str, float] = {}
    atr14 = ta.atr(h, l, c, length=14, mamode="rma", talib=False)
    for p in (20, 50, 200):
        e = ta.ema(c, length=p, talib=False)
        out[f"ema{p}"] = e.iloc[-1]
        out[f"ema{p}DistAtr"] = (c.iloc[-1] - e.iloc[-1]) / atr14.iloc[-1]
        if p == 50:
            out["ema50SlopePct"] = ta.roc(e, length=1, talib=False).iloc[-1]
    adx = ta.adx(h, l, c, length=14, talib=False)
    out["adx14"] = adx["ADX_14"].iloc[-1]
    out["rsi14"] = ta.rsi(c, length=14, talib=False).iloc[-1]
    out["macdHist"] = ta.macd(c, fast=12, slow=26, signal=9, talib=False)["MACDh_12_26_9"].iloc[-1]
    out["atr14"] = atr14.iloc[-1]
    out["atr20"] = ta.atr(h, l, c, length=20, mamode="rma", talib=False).iloc[-1]
    out["atrPct"] = ta.natr(h, l, c, length=14, mamode="rma", talib=False).iloc[-1]
    out["atrPctile180"] = rank_prev(atr14, 180)
    bb = ta.bbands(c, length=20, std=2.0, ddof=0, mamode="sma", talib=False)
    width = (bb["BBU_20_2.0"] - bb["BBL_20_2.0"]) / bb["BBM_20_2.0"]
    out["bbWidthPctile"] = rank_prev(width, 180)
    for p in (20, 50):
        dc = ta.donchian(h, l, lower_length=p, upper_length=p)
        hi, lo = dc[f"DCU_{p}_{p}"].iloc[-1], dc[f"DCL_{p}_{p}"].iloc[-1]
        out[f"donchHi{p}"], out[f"donchLo{p}"] = hi, lo
        out[f"donchPos{p}"] = (c.iloc[-1] - lo) / (hi - lo) if hi > lo else 0.5
    out["volXAvg"] = v.iloc[-1] / ta.sma(v, length=20, talib=False).iloc[-1]
    vw = ta.vwap(h, l, c, v, anchor="D")
    out["vwap"] = vw.iloc[-1]
    out["vwapDistPct"] = (c.iloc[-1] - vw.iloc[-1]) / vw.iloc[-1] * 100
    out["chgPct"] = ta.roc(c, length=1, talib=False).iloc[-1]
    return {k: float(x) for k, x in out.items()}


def compare(values: dict[str, float | None], ref: dict[str, float]) -> list[str]:
    bad = []
    for k, (a_tol, r_tol) in TOLERANCE.items():
        a, b = values.get(k), ref.get(k)
        if a is None or b is None or not math.isfinite(b):
            bad.append(f"{k}: worker={a} ref={b}")
            continue
        if abs(a - b) > a_tol + r_tol * abs(b) + 1e-12:
            bad.append(f"{k}: worker={a} ref={b} diff={a - b:.3g}")
    return bad


def main() -> None:
    worst: dict[str, float] = {}
    fails = 0
    for s in SYMBOLS:
        with open(f"{__import__('fixturelib').FIXTURES}/analysis/{s}-1h.json") as f:
            fx = json.load(f)
        bars = load_bars_fixture(s)["bars"]
        for st in [x for x in fx["steps"] if x["kind"] == "full"]:
            ref = reference(bars[st["start"]:st["end"]])
            vals = st["frame"]["values"]
            for k in TOLERANCE:
                a, b = vals.get(k), ref.get(k)
                if a is not None and b is not None and math.isfinite(b):
                    rel = abs(a - b) / max(abs(b), 1e-12)
                    worst[k] = max(worst.get(k, 0), rel)
            bad = compare(vals, ref)
            fails += bool(bad)
            if bad:
                print(s, st["closeTime"], bad, file=sys.stderr)
    for k in TOLERANCE:
        print(f"{k:16s} max rel diff {worst.get(k, float('nan')):.3g}")
    print("windows failing:", fails)


if __name__ == "__main__":
    main()
