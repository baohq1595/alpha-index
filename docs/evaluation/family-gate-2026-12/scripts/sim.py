"""A plain-number replica of the backtest runner (packages/backtest/src/runner.ts) for exit what-ifs, plus the gate
statistics of packages/ledger (stats.ts, daily.ts) so a variant's gate checks can be estimated without a full run.

Runner rules copied:
- entry at the open of the bar after the signal close; fills at mid +/- 7 bps (2 bps half spread + 5 bps perp_core);
  taker fee 0.05% on both fills; stop = entry -/+ stopMult x ATR(signal close);
- each bar: stop reached -> the first 1h bar that reached it fills at the stop, or at its open if it gapped;
- at the close: funding settlements up to the close; a symbol with no later bar exits at the close (delisting);
  best close ratchets, trail = best -/+ trailMult x ATR(this close); a trail through the close exits at the close,
  else it becomes the stop (no tick rounding here: < 1 tick per trailed exit);
- one position per symbol: a signal is taken only when the symbol has no open position or pending entry.
Not copied: equity-based sizing (min-notional skips), so R is the same as the runner's but no trade is skipped for
size. Extensions for what-ifs (each would be a new family version): a fixed R target (limit, maker fee, no slippage),
a time stop after N bars (exit at that close), a stop to break-even after +X R on a close.
"""
from __future__ import annotations

import json
import math
from dataclasses import dataclass, field

import numpy as np
import pandas as pd
from scipy.stats import norm

from common import DAY, candles, frames, funding

TF_MS = {"1h": 3_600_000, "4h": 14_400_000, "1d": DAY}
FEE_TAKER = 0.0005
FEE_MAKER = 0.0002
SLIP = 7 / 10_000


@dataclass
class Series:
    inst: str
    tf: str
    ot: np.ndarray
    ct: np.ndarray
    o: np.ndarray
    h: np.ndarray
    l: np.ndarray
    c: np.ndarray
    atr: np.ndarray
    p_ot: np.ndarray  # 1h path
    p_o: np.ndarray
    p_h: np.ndarray
    p_l: np.ndarray
    f_t: np.ndarray  # funding settlement times and rate x mark
    f_rm: np.ndarray
    d_ct: np.ndarray  # daily closes for the mark-to-market series
    d_c: np.ndarray
    by_close: dict = field(default_factory=dict)

    @property
    def last(self) -> int:
        return len(self.ct) - 1


def load_series(con, inst: str, tf: str, atr_key: str) -> Series:
    b = candles(con, inst, tf)
    fr = frames(con, inst, tf, [atr_key])
    # ATR of the latest frame at or before each close
    pos = np.searchsorted(fr.close_time.to_numpy(), b.close_time.to_numpy(), "right") - 1
    atr = np.where(pos >= 0, fr[atr_key].to_numpy()[np.clip(pos, 0, None)], np.nan)
    p = candles(con, inst, "1h", "c.open_time, c.open, c.high, c.low")
    fu = funding(con, inst)
    # mark falls back to the close of the bar the runner charges it in
    fpos = np.clip(np.searchsorted(b.close_time.to_numpy() + 1, fu.funding_time.to_numpy(), "left"), 0, len(b) - 1)
    mark = fu.mark_price.to_numpy()
    mark = np.where(np.isnan(mark), b.close.to_numpy()[fpos], mark)
    d = b if tf == "1d" else candles(con, inst, "1d")
    s = Series(inst, tf, b.open_time.to_numpy(), b.close_time.to_numpy(), b.open.to_numpy(), b.high.to_numpy(), b.low.to_numpy(),
               b.close.to_numpy(), atr, p.open_time.to_numpy(), p.open.to_numpy(), p.high.to_numpy(), p.low.to_numpy(),
               fu.funding_time.to_numpy(), fu.rate.to_numpy() * mark, d.close_time.to_numpy(), d.close.to_numpy())
    s.by_close = {int(t): i for i, t in enumerate(s.ct)}
    return s


def fund_sum(s: Series, a: int, b: int) -> float:
    i = np.searchsorted(s.f_t, a, "right")
    j = np.searchsorted(s.f_t, b, "right")
    return float(s.f_rm[i:j].sum())


@dataclass
class Exit:
    stop: float
    trail: float | None
    target_r: float | None = None
    max_bars: int | None = None
    be_at_r: float | None = None  # move the stop to entry once a close is >= this many R in profit


def simulate(s: Series, k: int, side: str, ex: Exit, to_ms: int, atr0: float | None = None):
    """one trade from the signal at bar k; None when there is no next bar, no ATR or the stop is below zero"""
    e = k + 1
    atr0 = s.atr[k] if atr0 is None else atr0
    if e > s.last or not (atr0 > 0) or s.ct[e] > to_ms:
        return None
    if s.ot[e] != s.ct[k] + 1:
        return None
    sg = 1.0 if side == "long" else -1.0
    mid = s.o[e]
    dist = ex.stop * atr0
    stop = mid - sg * dist
    if stop <= 0:
        return None
    best = mid
    trailed = False
    tgt = mid + sg * ex.target_r * dist if ex.target_r else None
    lastbar = s.last
    while lastbar >= 0 and s.ct[lastbar] > to_ms:
        lastbar -= 1

    def done(px, at, reason, fund_to, maker=False):
        ef = mid * (1 + sg * SLIP)
        xf = px if maker else px * (1 - sg * SLIP)
        gross = sg * (px - mid)
        fee = FEE_TAKER * ef + (FEE_MAKER if maker else FEE_TAKER) * xf
        slip = abs(ef - mid) + abs(xf - px)
        fnd = sg * fund_sum(s, int(s.ot[e]), int(fund_to))
        return dict(entry_i=e, exit_at=int(at), reason=reason, gross_r=gross / dist, fee_r=fee / dist, slip_r=slip / dist,
                    fund_r=fnd / dist, net_r=(gross - fee - slip - fnd) / dist,
                    net_r2x=(gross - 2 * fee - 2 * slip - (2 * fnd if fnd > 0 else fnd)) / dist,
                    entry_px=ef, exit_px=xf, dist=dist, side=side, opened_at=int(s.ot[e]))

    for d in range(e, lastbar + 1):
        hit_stop = s.l[d] <= stop if sg > 0 else s.h[d] >= stop
        hit_tgt = tgt is not None and (s.h[d] >= tgt if sg > 0 else s.l[d] <= tgt)
        if hit_stop or hit_tgt:
            a = np.searchsorted(s.p_ot, s.ot[d], "left")
            b = np.searchsorted(s.p_ot, s.ct[d], "right")
            for j in range(a, b):
                st = s.p_l[j] <= stop if sg > 0 else s.p_h[j] >= stop
                tg = tgt is not None and (s.p_h[j] >= tgt if sg > 0 else s.p_l[j] <= tgt)
                if st:  # a stop and a target in the same hour: the stop first (conservative)
                    gap = s.p_o[j] <= stop if sg > 0 else s.p_o[j] >= stop
                    return done(s.p_o[j] if gap else stop, s.p_ot[j], "trail" if trailed else "stop", s.p_ot[j])
                if tg:
                    gap = s.p_o[j] >= tgt if sg > 0 else s.p_o[j] <= tgt
                    return done(s.p_o[j] if gap else tgt, s.p_ot[j], "target", s.p_ot[j], maker=not gap)
            if hit_stop:  # no path bar: fill at the bar's open or the stop
                gap = s.o[d] <= stop if sg > 0 else s.o[d] >= stop
                return done(s.o[d] if gap else stop, s.ot[d], "trail" if trailed else "stop", s.ot[d])
        close = s.c[d]
        if d == s.last and s.ct[d] + TF_MS[s.tf] <= to_ms:
            return done(close, s.ct[d], "delisting", s.ct[d] + 1)
        if ex.max_bars is not None and d - e + 1 >= ex.max_bars:
            return done(close, s.ct[d], "time", s.ct[d] + 1)
        if ex.be_at_r is not None and sg * (close - mid) >= ex.be_at_r * dist and (stop - mid) * sg < 0:
            stop = mid
        if ex.trail is not None and s.atr[d] > 0:
            if (close > best) if sg > 0 else (close < best):
                best = close
            tr = best - sg * ex.trail * s.atr[d]
            if (tr > stop) if sg > 0 else (tr < stop):
                if (tr >= close) if sg > 0 else (tr <= close):
                    return done(close, s.ct[d], "trail", s.ct[d] + 1)
                stop = tr
                trailed = True
    return done(s.c[lastbar], s.ct[lastbar], "time", s.ct[lastbar] + 1)


def replay(s: Series, sigs: pd.DataFrame, ex: Exit, to_ms: int) -> list[dict]:
    """the runner's one-position-per-symbol rule over the symbol's stored signals (bar_close_time, side)"""
    out = []
    free_at = -1  # the symbol is free for a signal at close c when its last exit time <= c
    for r in sigs.itertuples():
        c = int(r.bar_close_time)
        if c < free_at:
            continue
        k = s.by_close.get(c)
        if k is None:
            continue
        t = simulate(s, k, r.side, ex, to_ms)
        if t is None:
            continue
        t["signal_at"] = c
        t["instrument"] = s.inst
        out.append(t)
        free_at = t["exit_at"]
    return out


# ---------------- gate statistics (packages/ledger/src/stats.ts, daily.ts)
EULER = 0.5772156649015329


def daily_r(tr: pd.DataFrame, closes: dict[str, tuple[np.ndarray, np.ndarray]], from_ms: int, to_ms: int) -> np.ndarray:
    first, last = from_ms // DAY, to_ms // DAY
    r = np.zeros(last - first + 1)

    def add(d, v):
        if 0 <= d - first < len(r):
            r[d - first] += v

    for t in tr.itertuples():
        sg = 1.0 if t.side == "long" else -1.0
        d0 = t.opened_at // DAY
        d1 = max(d0, (t.exit_at - 60_000) // DAY)
        k = sg / t.dist  # qty / risk = 1 / dist
        ct, cc = closes[t.instrument]
        prev, raw = t.entry_px, 0.0
        for d in range(d0, d1):
            j = np.searchsorted(ct, (d + 1) * DAY - 1)
            if j < len(ct) and ct[j] == (d + 1) * DAY - 1:
                add(d, k * (cc[j] - prev))
                raw += k * (cc[j] - prev)
                prev = cc[j]
        add(d1, k * (t.exit_px - prev))
        raw += k * (t.exit_px - prev)
        held = d1 - d0 + 1
        for d in range(d0, d1 + 1):
            add(d, -t.fund_r / held)
        rest = t.net_r - raw + t.fund_r
        add(d0, rest / 2)
        add(d1, rest / 2)
    return r


def dsr(sr: float, T: int, skew: float, kurt: float, n_trials: int) -> tuple[float, float]:
    term = 1 - skew * sr + (kurt - 1) / 4 * sr * sr
    var = term / (T - 1)
    sr0 = 0.0 if n_trials <= 1 else math.sqrt(var) * ((1 - EULER) * norm.ppf(1 - 1 / n_trials) + EULER * norm.ppf(1 - 1 / (n_trials * math.e)))
    return float(norm.cdf((sr - sr0) * math.sqrt(T - 1) / math.sqrt(term))), sr0


def gate(tr: pd.DataFrame, daily: np.ndarray, n_trials: int) -> dict:
    from common import block_ci
    x = tr.net_r.to_numpy()
    n, mu, sd = len(x), x.mean(), x.std(ddof=1)
    lo, hi = block_ci((tr.opened_at // DAY).to_numpy(), x)
    sr = daily.mean() / daily.std(ddof=1)
    m = daily - daily.mean()
    m2, m3, m4 = (m ** 2).mean(), (m ** 3).mean(), (m ** 4).mean()
    sk, ku = m3 / m2 ** 1.5, m4 / m2 ** 2
    p, sr0 = dsr(sr, len(daily), sk, ku, n_trials)
    nreq = max(100, math.ceil((2 * sd / mu) ** 2)) if mu > 0 else math.inf
    return dict(n=n, sum_net=x.sum(), sum_gross=tr.gross_r.sum(), mean=mu, sd=sd, ci_lo=lo, ci_hi=hi,
                mean_2x=tr.net_r2x.mean(), cost_r=(tr.fee_r + tr.slip_r + tr.fund_r).mean(), fund_r=tr.fund_r.mean(),
                n_req=nreq, sr_daily=sr, sr_annual=sr * math.sqrt(365), skew=sk, kurt=ku, dsr=p, sr0=sr0, n_trials=n_trials,
                win=(x > 0).mean(), hold_bars=None)
