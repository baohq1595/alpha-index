"""Daily mark-to-market returns of a family (definition: docs/PROGRESS.md, "Family statistics (WP-18 core)").

Each trade's net R is spread over its days: the move from the fill to each daily close, then to the exit, in R
(qty x side x price move / risk); funding evenly over the days held; fees and the rest (cash result minus the price
path) half on the entry day and half on the exit day, so a trade's days sum to its net R. A day without a close carries
the last price. An exit up to a minute after midnight belongs to the day before. Family return per day =
risk % x the day's R, over every calendar day of the window (flat days are 0).
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from .db import DAY


def daily_series(trades: pd.DataFrame, close_at, start: int, end: int, risk_pct: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """returns (day starts, R per day, return per day); close_at(instrument, day close time) -> close or None"""
    first, last = start // DAY, end // DAY
    r = np.zeros(last - first + 1)

    def add(d: int, v: float) -> None:
        if 0 <= d - first < len(r):
            r[d - first] += v

    for t in trades.itertuples():
        s = 1 if t.side == "long" else -1
        d0 = t.opened_at // DAY
        d1 = max(d0, (t.closed_at - 60_000) // DAY)
        k = (t.qty * s) / t.risk
        prev, raw = t.entry, 0.0
        for d in range(d0, d1):
            c = close_at(t.instrument, (d + 1) * DAY - 1)
            if c is None:
                continue
            add(d, k * (c - prev))
            raw += k * (c - prev)
            prev = c
        add(d1, k * (t.exit - prev))
        raw += k * (t.exit - prev)
        held = d1 - d0 + 1
        for d in range(d0, d1 + 1):
            add(d, -t.funding_r / held)
        rest = t.net_r - raw + t.funding_r
        add(d0, rest / 2)
        add(d1, rest / 2)
    days = (np.arange(len(r)) + first) * DAY
    return days, r, r * risk_pct / 100


def benchmark_returns(days: np.ndarray, close_at) -> np.ndarray:
    """close-to-close returns on the same days, 0 when either close is missing"""
    out = np.zeros(len(days))
    for i, d in enumerate(days):
        c, p = close_at(int(d) + DAY - 1), close_at(int(d) - 1)
        if c is not None and p is not None and p > 0:
            out[i] = c / p - 1
    return out
