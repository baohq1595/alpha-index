"""Placebo baseline (definition: docs/PROGRESS.md, "Family statistics (WP-18 core)"; packages/ledger/src/placebo.ts).

For each real trade, an entry 1-30 days after its signal (in bars of the family's timeframe: 30 on 1d, 180 on 4h, 720
on 1h) on the same symbol and side, run under the family's exit template and the backtest costs; repeated (1,000 by
default); the real mean's percentile among the repeat means.
The draws come from the ledger's generator (seed XOR fnv1a(symbol) per symbol), so the sidecar draws the same bars.

Exit rules (the backtest runner's): entry at the open after the signal close, stop at entry -/+ stopMult x ATR(signal);
each bar: the stop reached -> the first hourly bar that reached it fills at the stop, or at its open if it gapped
(no hourly bars -> the bar itself); last bar of a symbol that stops trading -> exit at its close; with maxHoldBars = n,
exit at the close of the n-th bar counting the entry bar; at the close the best close ratchets and trail = best -/+
trailMult x ATR(close), rounded to the tick toward the market in Decimal as the runner sends it: a trail through the
close exits there, else it becomes the stop; end of the window -> exit at the last close. Costs: taker fee both sides, slippage per side, funding
side x rate x mark per settlement held.
"""

from __future__ import annotations

import math
import sqlite3
from bisect import bisect_right
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal

import numpy as np

from . import db
from .rng import Stream, fnv1a
from .stats import percentile_of

TF_MS = {"1h": 3_600_000, "4h": 4 * 3_600_000, "1d": db.DAY}


def after_bars(tf: str) -> int:
    """the default draw window, 30 days, in bars of the timeframe (placebo.ts placeboAfterBars)"""
    return round(30 * db.DAY / TF_MS[tf])


def _js_decimal(x: float) -> Decimal:
    """decimal.js reads a JS number through its shortest string, as repr does in Python"""
    return Decimal(repr(float(x)))


class SymbolSeries:
    def __init__(self, con: sqlite3.Connection, instrument: str, analysis_version: str, atr_key: str, to: int, tf: str = "1d", path_tf: str = "1h"):
        self.con, self.instrument, self.path_tf = con, instrument, path_tf
        row = con.execute("SELECT tick_size FROM instruments WHERE id=?", (instrument,)).fetchone()
        self.tick: Decimal | None = Decimal(row["tick_size"]) if row else None
        c = db.candles(con, instrument, tf, 0, to)
        self.open_time = c["open_time"].tolist()
        self.close_time = c["close_time"].tolist()
        self.open = c["open"].tolist()
        self.high = c["high"].tolist()
        self.low = c["low"].tolist()
        self.close = c["close"].tolist()
        self.by_close = {t: i for i, t in enumerate(self.close_time)}
        # ATR of the latest frame at or before each close; a frame without a finite number resets it to None
        fr = db.frames(con, instrument, tf, analysis_version, to)
        self.atr: list[float | None] = []
        fi, atr = 0, None
        for ct in self.close_time:
            while fi < len(fr) and fr[fi][0] <= ct:
                v = fr[fi][1].get(atr_key)
                atr = float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) else None
                fi += 1
            self.atr.append(atr)
        # funding: rate x mark per settlement, the mark falling back to the close of the bar it is charged in
        self.fund_time: list[int] = []
        self.fund_rate_mark: list[float] = []
        if self.close_time:
            bi = 0
            for ft, rate, mark in db.funding_rates(con, instrument, self.open_time[0], to + 1):
                while bi < len(self.close_time) - 1 and self.close_time[bi] + 1 < ft:
                    bi += 1
                self.fund_time.append(ft)
                self.fund_rate_mark.append(rate * (mark if mark is not None else self.close[bi]))
        self._path: dict[int, list[tuple[int, float, float, float]]] = {}

    def __len__(self) -> int:
        return len(self.close_time)

    def finer(self, i: int) -> list[tuple[int, float, float, float]]:
        """(open_time, open, high, low) of the hourly bars inside daily bar i"""
        if i not in self._path:
            p = db.candles(self.con, self.instrument, self.path_tf, self.open_time[i], self.close_time[i])
            self._path[i] = list(zip(p["open_time"].tolist(), p["open"].tolist(), p["high"].tolist(), p["low"].tolist()))
        return self._path[i]

    def funding_sum(self, a: int, b: int) -> float:
        """sum of rate x mark over settlements in (a, b]"""
        s = 0.0
        k = bisect_right(self.fund_time, a)
        while k < len(self.fund_time) and self.fund_time[k] <= b:
            s += self.fund_rate_mark[k]
            k += 1
        return s


def simulate_trade(s: SymbolSeries, k: int, side: str, tpl: dict, to: int, tf_ms: int, last_bar: int, fee_rate: float, slip_bps: float):
    """one trade from the signal at bar k (entry at bar k + 1): (net R, exit reason, exit price, exit time) or None"""
    e = k + 1
    atr0 = s.atr[k]
    if e > last_bar or atr0 is None or atr0 <= 0:
        return None
    if s.open_time[e] != s.close_time[k] + 1:  # a gap: the runner's next bar would be missing
        return None
    sg = 1 if side == "long" else -1
    entry_mid = s.open[e]
    dist = tpl["stop_atr_mult"] * atr0
    stop = entry_mid - sg * dist
    if stop <= 0:
        return None
    best, trailed = entry_mid, False
    slip = slip_bps / 10_000
    symbol_last = len(s) - 1

    def done(px: float, at: int, reason: str, fund_to: int):
        entry_fill = entry_mid * (1 + sg * slip)
        exit_fill = px * (1 - sg * slip)
        cash = sg * (exit_fill - entry_fill) - fee_rate * (entry_fill + exit_fill) - sg * s.funding_sum(s.open_time[e], fund_to)
        return cash / dist, reason, px, at

    for d in range(e, last_bar + 1):
        if (s.low[d] <= stop) if sg == 1 else (s.high[d] >= stop):
            sub = next(((ot, o) for ot, o, h, lo in s.finer(d) if ((lo <= stop) if sg == 1 else (h >= stop))), (s.open_time[d], s.open[d]))
            gapped = (sub[1] <= stop) if sg == 1 else (sub[1] >= stop)
            return done(sub[1] if gapped else stop, sub[0], "trail" if trailed else "stop", sub[0])
        close = s.close[d]
        if d == symbol_last and s.close_time[d] + tf_ms <= to:
            return done(close, s.close_time[d], "delisting", s.close_time[d] + 1)
        if tpl.get("max_hold_bars") and d - e + 1 >= tpl["max_hold_bars"]:
            return done(close, s.close_time[d], "time", s.close_time[d] + 1)
        if tpl["trail_atr_mult"] is not None:
            atr = s.atr[d]
            if atr is not None:
                if (close > best) if sg == 1 else (close < best):
                    best = close
                # rounded to the tick toward the market (a sell stop up, a buy stop down), in Decimal as placebo.ts does
                off = _js_decimal(atr * tpl["trail_atr_mult"])
                raw = _js_decimal(best) - off if sg == 1 else _js_decimal(best) + off
                if s.tick is not None:
                    raw = (raw / s.tick).to_integral_value(ROUND_CEILING if sg == 1 else ROUND_FLOOR) * s.tick
                trail = float(raw)
                if (trail > stop) if sg == 1 else (trail < stop):
                    if (trail >= close) if sg == 1 else (trail <= close):
                        return done(close, s.close_time[d], "trail", s.close_time[d] + 1)
                    stop, trailed = trail, True
    return done(s.close[last_bar], s.close_time[last_bar], "time", s.close_time[last_bar] + 1)


def run_placebo(con: sqlite3.Connection, trades, tpl: dict, analysis_version: str, start: int, end: int, repeats: int, seed: int,
                fee_rate: float, slip_bps: float, before: int = 0, after: int | None = None, tf: str = "1d", path_tf: str = "1h") -> dict:
    if tf not in TF_MS:
        raise ValueError(f"placebo: timeframe {tf} is not supported")
    tf_ms = TF_MS[tf]
    after = after_bars(tf) if after is None else after
    if before + after < 1:
        raise ValueError("placebo: the draw window is empty")

    def offset(u: float) -> int:
        j = math.floor(u * (before + after))
        return j - before if j < before else j - before + 1

    sums = np.zeros(repeats)
    counts = np.zeros(repeats)
    by_symbol: dict[str, list[tuple[str, int]]] = {}
    for t in trades.itertuples():
        by_symbol.setdefault(t.instrument, []).append((t.side, t.signal_at))
    for instrument in sorted(by_symbol):
        s = SymbolSeries(con, instrument, analysis_version, tpl["atr_key"], end, tf, path_tf)
        last_bar = len(s) - 1
        while last_bar >= 0 and s.close_time[last_bar] > end:
            last_bar -= 1
        first_signal = next((i for i, c in enumerate(s.close_time) if c > start), -1)
        if first_signal < 0 or last_bar < 1:
            continue
        memo: dict[tuple[int, str], object] = {}

        def sim_at(k: int, side: str):
            if (k, side) not in memo:
                memo[(k, side)] = simulate_trade(s, k, side, tpl, end, tf_ms, last_bar, fee_rate, slip_bps)
            return memo[(k, side)]

        rnd = Stream((seed ^ fnv1a(instrument)) & 0xFFFFFFFF)
        anchors = []
        for side, signal_at in by_symbol[instrument]:
            k = s.by_close.get(signal_at)
            if k is None:  # nearest earlier bar
                k = bisect_right(s.close_time, signal_at) - 1
            anchors.append((side, k))
        for rep in range(repeats):
            for side, ak in anchors:
                if ak < 0:
                    continue
                for _ in range(20):
                    k = ak + offset(rnd.next())
                    if k < first_signal or k >= last_bar:
                        continue
                    r = sim_at(k, side)
                    if r is None:
                        continue
                    sums[rep] += r[0]
                    counts[rep] += 1
                    break
    with np.errstate(invalid="ignore", divide="ignore"):
        means = sums / counts
    real_mean = float(np.mean(trades["net_r"].to_numpy()))
    return {
        "real_mean": real_mean, "means": means, "percentile": percentile_of(real_mean, means),
        "drawn_per_repeat": float(np.mean(counts)), "mean_of_means": float(np.mean(means)),
    }
