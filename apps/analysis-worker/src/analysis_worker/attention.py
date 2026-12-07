"""Feature set radar@1.0.0: attention features at the last closed bar (docs/plans/attention-radar.md, section 2).

Inputs are exchange data only: quote volume, trade count and taker-buy quote volume per bar. ATR and the Donchian
channel come from TA-Lib, medians from numpy. Every baseline excludes the current bar, so a spike does not hide itself.
Event thresholds and labels are not here: they are rules on these numbers (attention@1.0.0 in packages/radar).
"""
from __future__ import annotations

import math
from typing import Any

from .features import DAY_MS, TF_MS, RequestError, _dec, _safe, num
from .libs import np, talib

VERSION = "radar@1.0.0"
WINDOW = 1000  # bars per request, part of the version; 1h needs 20 days (480 bars) for the same-hour baseline
TFS = ("1h", "1d")

SPEC: dict[str, Any] = {
    "window": WINDOW,
    "baselineBars": 20,  # rvol, trades_x, avg_trade_x: median of the previous 20 bars, current bar excluded
    "todDays": 20,  # rvol_tod (1h): median of the same UTC hour over the previous 20 days
    "minBaseline": 10,  # fewer samples than this -> null (not warm yet)
    "atr": 14,  # atr = ATR(14) at the previous bar; move_atr = (close - previous close) / atr
    "donchian": 20,  # +1 close above the previous 20 bars' high, -1 below their low
    # attention run (1h): the streak of "hot" bars (same-hour RVOL >= runRvol) the current bar belongs to, walking back
    # and allowing up to runGapBars quiet bars in a row inside it; at most runMaxBars back
    "runRvol": 4,
    "runGapBars": 3,
    "runMaxBars": 240,
}
KEYS = ["rvol", "rvol_tod", "trades_x", "avg_trade_x", "taker_share", "move_atr", "chg_pct", "donchian",
        "upper_wick", "lower_wick", "qv", "qv_24h", "trades", "atr",
        "run_bars", "run_start_open", "run_chg_pct", "run_off_high_pct"]


def _parse(bars: list[dict[str, Any]], tf: str) -> dict[str, np.ndarray]:
    if tf not in TFS:
        raise RequestError(f"radar features are defined for {', '.join(TFS)}, not {tf!r}")
    if not isinstance(bars, list) or not bars:
        raise RequestError("bars must be a non-empty list")
    if len(bars) > WINDOW:
        raise RequestError(f"window has {len(bars)} bars; the version allows at most {WINDOW}")
    ot: list[int] = []
    cols: dict[str, list[float]] = {k: [] for k in ("open", "high", "low", "close", "quoteVolume", "takerBuyQuote", "trades")}
    for i, b in enumerate(bars):
        if not isinstance(b.get("openTime"), int) or not isinstance(b.get("closeTime"), int):
            raise RequestError(f"bar {i}: openTime/closeTime must be integers (UTC ms)")
        if b["closeTime"] - b["openTime"] + 1 != TF_MS[tf]:
            raise RequestError(f"bar {i}: closeTime - openTime does not match tf {tf}")
        ot.append(b["openTime"])
        for k in ("open", "high", "low", "close", "quoteVolume"):
            cols[k].append(float(_dec(b.get(k), f"bar {i}.{k}")))
        tbq = b.get("takerBuyQuote")
        cols["takerBuyQuote"].append(float(_dec(tbq, f"bar {i}.takerBuyQuote")) if tbq is not None else math.nan)
        tr = b.get("trades")
        if tr is not None and (not isinstance(tr, int) or isinstance(tr, bool) or tr < 0):
            raise RequestError(f"bar {i}.trades must be a non-negative integer")
        cols["trades"].append(float(tr) if tr is not None else math.nan)
    for a, b in zip(ot, ot[1:]):
        if b <= a:
            raise RequestError("bars must be strictly increasing in openTime")
    out = {k: np.array(v, dtype=np.float64) for k, v in cols.items()}
    out["openTime"] = np.array(ot, dtype=np.int64)
    return out


def _ratio_to_median(x: float, base: np.ndarray) -> float | None:
    base = base[np.isfinite(base)]
    if len(base) < SPEC["minBaseline"] or not math.isfinite(x):
        return None
    m = float(np.median(base))
    return x / m if m > 0 else None


def _attention_run(o: np.ndarray, h: np.ndarray, c: np.ndarray, qv: np.ndarray, ot: np.ndarray) -> dict[str, float | None]:
    """How long the current attention lasted: bars since its first hot bar, the price then, change since, off the high."""
    idx = {int(t): i for i, t in enumerate(ot)}
    n = len(c)

    def hot(j: int) -> bool:
        base = np.array([qv[idx[k]] for k in (int(ot[j]) - d * DAY_MS for d in range(1, SPEC["todDays"] + 1)) if k in idx])
        r = _ratio_to_median(qv[j], base)
        return r is not None and r >= SPEC["runRvol"]

    start: int | None = None
    gap = 0
    for j in range(n - 1, max(-1, n - 1 - SPEC["runMaxBars"]), -1):
        if hot(j):
            start, gap = j, 0
        else:
            gap += 1
            if gap > SPEC["runGapBars"]:
                break
    if start is None:
        return {"run_bars": 0.0, "run_start_open": None, "run_chg_pct": None, "run_off_high_pct": None}
    hi = float(h[start:].max())
    return {
        "run_bars": float(n - start),
        "run_start_open": num(o[start]),
        "run_chg_pct": num((c[-1] / o[start] - 1) * 100) if o[start] > 0 else None,
        "run_off_high_pct": num((c[-1] / hi - 1) * 100) if hi > 0 else None,
    }


def compute_attention(req: dict[str, Any]) -> dict[str, Any]:
    tf = req.get("tf")
    if req.get("version") != VERSION:
        raise RequestError(f"this worker computes {VERSION}, not {req.get('version')!r}")
    a = _parse(req.get("bars"), tf)  # type: ignore[arg-type]
    n = len(a["close"])
    o, h, l, c, qv, tbq, tr, ot = a["open"], a["high"], a["low"], a["close"], a["quoteVolume"], a["takerBuyQuote"], a["trades"], a["openTime"]  # noqa: E741
    nb = SPEC["baselineBars"]
    prev = slice(max(0, n - 1 - nb), n - 1)
    f: dict[str, float | None] = {k: None for k in KEYS}
    f["qv"] = num(qv[-1])
    f["rvol"] = num(_ratio_to_median(qv[-1], qv[prev]))
    if tf == "1h":
        want = {int(ot[-1]) - k * DAY_MS for k in range(1, SPEC["todDays"] + 1)}
        same_hour = qv[np.isin(ot, list(want))]
        f["rvol_tod"] = num(_ratio_to_median(qv[-1], same_hour))
        last24 = ot >= ot[-1] - (24 - 1) * TF_MS["1h"]
        if int(last24.sum()) == 24:
            f["qv_24h"] = num(qv[last24].sum())
        f.update(_attention_run(o, h, c, qv, ot))
    else:
        f["qv_24h"] = num(qv[-1])
    if math.isfinite(tr[-1]):
        f["trades"] = num(tr[-1])
        f["trades_x"] = num(_ratio_to_median(tr[-1], tr[prev]))
        with np.errstate(divide="ignore", invalid="ignore"):
            avg = np.where(tr > 0, qv / tr, np.nan)
        f["avg_trade_x"] = num(_ratio_to_median(avg[-1], avg[prev]))
    if math.isfinite(tbq[-1]) and qv[-1] > 0:
        f["taker_share"] = num(tbq[-1] / qv[-1])
    if n >= 2:
        f["chg_pct"] = num((c[-1] / c[-2] - 1) * 100) if c[-2] > 0 else None
        atr = _safe(talib.ATR, n, h, l, c, timeperiod=SPEC["atr"])
        if math.isfinite(atr[-2]) and atr[-2] > 0:
            f["atr"] = num(atr[-2])
            f["move_atr"] = num((c[-1] - c[-2]) / atr[-2])
        hi = _safe(talib.MAX, n, h, timeperiod=SPEC["donchian"])
        lo = _safe(talib.MIN, n, l, timeperiod=SPEC["donchian"])
        if math.isfinite(hi[-2]) and math.isfinite(lo[-2]):
            f["donchian"] = 1.0 if c[-1] > hi[-2] else -1.0 if c[-1] < lo[-2] else 0.0
    rng = h[-1] - l[-1]
    if rng > 0:
        f["upper_wick"] = num((h[-1] - max(o[-1], c[-1])) / rng)
        f["lower_wick"] = num((min(o[-1], c[-1]) - l[-1]) / rng)
    return {"version": VERSION, "tf": tf, "closeTime": int(ot[-1]) + TF_MS[tf] - 1, "features": f}
