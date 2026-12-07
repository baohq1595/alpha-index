"""Book setups (Beggs, The YTC Price Action Trader) as rules, each used in the market situation the book assigns it,
next to trend@1.0.0. Research only: no family version, nothing registered. Read-only on market.db and backtests.

Everything below was fixed from the book before any result was seen (section 11.6 / beggs_study_note.md), except the
choice of trading timeframe, fixed from tables/timeframe_costs.csv (a 1-ATR stop costs 0.04 R on 1d, 0.10 R on 4h,
0.21 R on 1h, 0.33 R on 15m).

Timeframes: trading timeframe 1d (swings, trend state, setups), fills and stops resolved on the 1h path.
Swings: a pivot high has two bars with lower highs on each side, usable 2 bars later (no lookahead).
Situation at a bar, from confirmed swings:
  up    = last two swing highs rising, last two swing lows rising, close above the last swing low;
  down  = mirror; range = anything else (bounds: highest of the last two swing highs, lowest of the last two lows).
Setups (long described; shorts mirrored):
  breakout  trend@1.0.0: close above the previous 50-day high; market entry next open; 3 ATR stop, 3 ATR trail.
  bpb       breakout pullback: after a trend@1.0.0 breakout, the first down-close bar(s) that do not close back below
            the broken level; buy stop at the high of the latest down-close bar (the LWP), within 10 bars; stop
            0.25 ATR under the pullback low; new highs have no T1, so the whole position trails 3 ATR (book: trail).
  pb        pullback in an uptrend: down-close bar(s) after the leg high, holding above the last swing low; buy stop
            at the latest down-close bar's high within 10 bars; stop 0.25 ATR under the pullback low;
            T1 = the leg high; skip unless reward to T1 >= risk (the book's LRP rule).
  tst       test of range support (situation range): a bar trades within 0.25 ATR of the range low, closes above
            the low - 0.25 ATR, and the 5-bar approach fell less than 1.5 ATR (no strength into support);
            buy stop at that bar's high within 3 bars; stop 0.25 ATR under the lowest low of the test;
            T1 = range middle, T2 = range top; skip unless reward to T1 >= risk.
  bof       breakout failure at the last swing low (not in a downtrend: the book avoids counter-trend BOF against a
            steady trend): a close below the level, then a close back above it within 3 bars; buy stop at that
            reclaim bar's high within 3 bars; stop 0.25 ATR under the lowest low since the break;
            T1 = the last swing high; skip unless reward to T1 >= risk; the second half trails 3 ATR.
Management (book, ch. 4.5): two halves. Half 1 exits at T1 (limit, maker); then half 2's stop goes to breakeven.
Half 2 exits at T2 when there is one, else trails 3 ATR(20) from the best close. Time stop: if T1 is not reached
within 10 bars and the trade is not +0.5 R at a close, exit at that close (the book's "nothing happened").
Fills: a stop entry fills at the LWP, or the open if it gapped through; in the fill hour the stop counts only if the
hour closes beyond it. Costs as sim.py: taker 0.05% + 7 bps a side on stop/market fills, maker 0.02% on targets,
funding charged.
Book routing (fixed in advance from the book's table, p.250-255): with-trend PB and BPB; TST and BOF in a range;
BOF also allowed in an uptrend at a swing low (failed pullback break); no counter-trend TST/BOF against a steady
trend. Plus our own crowded gate (no new long when > 60% of perp_core is above EMA 200).
Writes tables/ytc_setups.csv (setup x situation x period), tables/ytc_portfolios.csv, and the trades parquet.
"""
from __future__ import annotations

import json
import math
import pickle
import sys

import numpy as np
import pandas as pd

from common import DAY, FROM_MS, OUT, TABLES, TO_MS
from sim import FEE_MAKER, FEE_TAKER, SLIP, Series, daily_r, dsr, fund_sum

SPLIT_MS = int(pd.Timestamp("2024-01-01", tz="UTC").value // 1_000_000)
BUF = 0.25
TRAIL = 3.0


# ---------------------------------------------------------------- trade manager (two parts, 1h-path fills)
def manage(s: Series, d0: int, j0: int | None, px: float, stop: float, sg: float, t1: float | None, t2: float | None,
           trail2: bool, time_stop: int | None, lenient: bool, to_ms: int, atr_trail: float = TRAIL,
           entry_maker: bool = False, max_bars: int | None = None):
    """run a position opened in daily bar d0 (1h index j0 of the fill; None = the bar's open) to its exit.
    Parts: half 1 to t1 (if t1), half 2 to t2 or trail; with no t1 the whole position is one part (trail/t2)."""
    dist = sg * (px - stop)
    if not dist > 0:
        return None
    parts = [{"w": 0.5, "tgt": t1, "open": True}, {"w": 0.5, "tgt": t2, "open": True}] if t1 is not None else \
        [{"w": 1.0, "tgt": t2, "open": True}]
    exits = []  # (weight, price, time, maker, reason)
    best = px
    lastbar = s.last
    while lastbar >= 0 and s.ct[lastbar] > to_ms:
        lastbar -= 1
    if d0 > lastbar:
        return None
    t1_hit = False

    def close_part(p, price, at, maker, reason):
        p["open"] = False
        exits.append((p["w"], price, at, maker, reason))

    for d in range(d0, lastbar + 1):
        a = np.searchsorted(s.p_ot, s.ot[d], "left")
        b = np.searchsorted(s.p_ot, s.ct[d], "right")
        if d == d0 and j0 is not None:
            a = j0
        live = [p for p in parts if p["open"]]
        lo_hit = (s.l[d] <= stop) if sg > 0 else (s.h[d] >= stop)
        tg_hit = any(p["tgt"] is not None and ((s.h[d] >= p["tgt"]) if sg > 0 else (s.l[d] <= p["tgt"])) for p in live)
        if (lo_hit or tg_hit) and a < b:
            for j in range(a, b):
                live = [p for p in parts if p["open"]]
                if not live:
                    break
                st = (s.p_l[j] <= stop) if sg > 0 else (s.p_h[j] >= stop)
                if st and lenient and d == d0 and j == a and j0 is not None:
                    nxt = s.p_o[j + 1] if j + 1 < len(s.p_o) else s.c[d]
                    st = (nxt <= stop) if sg > 0 else (nxt >= stop)
                if st:
                    gap = ((s.p_o[j] <= stop) if sg > 0 else (s.p_o[j] >= stop)) and not (d == d0 and j == a and j0 is not None)
                    for p in live:
                        close_part(p, s.p_o[j] if gap else stop, s.p_ot[j], False, "stop" if not t1_hit else "be/trail")
                    break
                for p in live:
                    if p["tgt"] is not None and ((s.p_h[j] >= p["tgt"]) if sg > 0 else (s.p_l[j] <= p["tgt"])):
                        gap = (s.p_o[j] >= p["tgt"]) if sg > 0 else (s.p_o[j] <= p["tgt"])
                        close_part(p, s.p_o[j] if gap else p["tgt"], s.p_ot[j], not gap, "target")
                        if p is parts[0] and t1 is not None:
                            t1_hit = True
                            stop = max(stop, px) if sg > 0 else min(stop, px)  # half 2 to breakeven
        elif lo_hit:  # no 1h path for this day
            for p in live:
                gap = (s.o[d] <= stop) if sg > 0 else (s.o[d] >= stop)
                close_part(p, s.o[d] if gap else stop, s.ot[d], False, "stop")
        live = [p for p in parts if p["open"]]
        if not live:
            break
        close = s.c[d]
        if d == s.last and s.ct[d] + DAY <= to_ms:
            for p in live:
                close_part(p, close, s.ct[d], False, "delisting")
            break
        if time_stop is not None and not t1_hit and d - d0 + 1 >= time_stop and sg * (close - px) < 0.5 * dist:
            for p in live:
                close_part(p, close, s.ct[d], False, "time")
            break
        if max_bars is not None and d - d0 + 1 >= max_bars:
            for p in live:
                close_part(p, close, s.ct[d], False, "time")
            break
        if (close > best) if sg > 0 else (close < best):
            best = close
        trailing = [p for p in live if p["tgt"] is None and (trail2 or t1 is None)]
        if trailing and s.atr[d] > 0 and (t1 is None or t1_hit or len(parts) == 1):
            tr = best - sg * atr_trail * s.atr[d]
            if (tr > stop) if sg > 0 else (tr < stop):
                if (tr >= close) if sg > 0 else (tr <= close):
                    for p in live:
                        close_part(p, close, s.ct[d], False, "trail")
                    break
                stop = tr
    else:
        for p in [p for p in parts if p["open"]]:
            close_part(p, s.c[lastbar], s.ct[lastbar], False, "end")
    if not exits:
        return None
    opened = int(s.p_ot[j0]) if j0 is not None else int(s.ot[d0])
    ef = px if entry_maker else px * (1 + sg * SLIP)  # a resting limit entry: maker fee, no slippage
    gross = fee = slip = 0.0
    for w, xp, at, maker, _ in exits:
        xf = xp if maker else xp * (1 - sg * SLIP)
        gross += w * sg * (xp - px)
        fee += w * ((FEE_MAKER if entry_maker else FEE_TAKER) * ef + (FEE_MAKER if maker else FEE_TAKER) * xf)
        slip += w * (abs(ef - px) + abs(xf - xp))
    fnd = 0.0
    for w, xp, at, maker, _ in exits:
        fnd += w * sg * fund_sum(s, opened, int(at))
    exit_at = int(max(e[2] for e in exits))
    exit_px = sum(e[0] * e[1] for e in exits)
    reasons = "+".join(e[4] for e in exits)
    return dict(opened_at=opened, exit_at=exit_at, entry_px=ef, exit_px=exit_px, dist=dist, gross_r=gross / dist,
                fee_r=fee / dist, slip_r=slip / dist, fund_r=fnd / dist, net_r=(gross - fee - slip - fnd) / dist,
                net_r2x=(gross - 2 * fee - 2 * slip - (2 * fnd if fnd > 0 else fnd)) / dist, reason=reasons,
                side="long" if sg > 0 else "short", t1_hit=t1_hit)


def stop_fill(s: Series, f: int, lwp: float, sg: float):
    """a stop order at lwp in daily bar f: (fill price, 1h index, gapped) or None"""
    if not ((s.h[f] >= lwp) if sg > 0 else (s.l[f] <= lwp)):
        return None
    a = np.searchsorted(s.p_ot, s.ot[f], "left")
    b = np.searchsorted(s.p_ot, s.ct[f], "right")
    if (s.o[f] >= lwp) if sg > 0 else (s.o[f] <= lwp):
        return s.o[f], (a if a < b else None), True
    for j in range(a, b):
        if (s.p_h[j] >= lwp) if sg > 0 else (s.p_l[j] <= lwp):
            return lwp, j, False
    return lwp, None, False


# ---------------------------------------------------------------- structure
def swings(s: Series):
    h, l = s.h, s.l
    n = len(h)
    sh = np.zeros(n, bool)
    sl = np.zeros(n, bool)
    for i in range(2, n - 2):
        sh[i] = h[i] > h[i - 1] and h[i] > h[i - 2] and h[i] >= h[i + 1] and h[i] >= h[i + 2]
        sl[i] = l[i] < l[i - 1] and l[i] < l[i - 2] and l[i] <= l[i + 1] and l[i] <= l[i + 2]
    return sh, sl


def structure(s: Series):
    """per bar q (using swings confirmed by q): state, last two swing highs/lows and their bar indices"""
    sh, sl = swings(s)
    n = len(s.c)
    st = np.array(["none"] * n, dtype=object)
    SH1 = np.full(n, np.nan); SH2 = np.full(n, np.nan); SL1 = np.full(n, np.nan); SL2 = np.full(n, np.nan)
    iSL1 = np.full(n, -1)
    H, L = [], []
    for q in range(n):
        i = q - 2
        if i >= 2:
            if sh[i]:
                H.append((i, s.h[i]))
            if sl[i]:
                L.append((i, s.l[i]))
        if len(H) >= 2 and len(L) >= 2:
            SH1[q], SH2[q], SL1[q], SL2[q] = H[-1][1], H[-2][1], L[-1][1], L[-2][1]
            iSL1[q] = L[-1][0]
            if H[-1][1] > H[-2][1] and L[-1][1] > L[-2][1] and s.c[q] > L[-1][1]:
                st[q] = "up"
            elif H[-1][1] < H[-2][1] and L[-1][1] < L[-2][1] and s.c[q] < H[-1][1]:
                st[q] = "down"
            else:
                st[q] = "range"
    iSH1 = np.full(n, -1)
    last = -1
    for q in range(n):
        if q - 2 >= 2 and sh[q - 2]:
            last = q - 2
        iSH1[q] = last
    return st, SH1, SH2, SL1, SL2, iSL1, iSH1


def situation(st: str, sg: float) -> str:
    if st == "range":
        return "range"
    if st == "none":
        return "none"
    return "with" if (st == "up") == (sg > 0) else "against"


# ---------------------------------------------------------------- setups
def gen_breakout(s, sig_k, sg):
    """trend@1.0.0 at signal bar k"""
    e = sig_k + 1
    if e > s.last or not s.atr[sig_k] > 0 or s.ot[e] != s.ct[sig_k] + 1:
        return None
    px = s.o[e]
    return manage(s, e, None, px, px - sg * 3 * s.atr[sig_k], sg, None, None, True, None, False, TO_MS)


def gen_bpb(s, k, sg, level):
    a = s.atr[k]
    lwp = ext = None
    for q in range(k + 1, min(k + 10, s.last) + 1):
        if lwp is not None:
            f = stop_fill(s, q, lwp, sg)
            if f is not None:
                px, j, gapped = f
                stop = ext - sg * BUF * a
                if not sg * (px - stop) > 0:
                    return None
                t = manage(s, q, j, px, stop, sg, None, None, True, None, not gapped, TO_MS)
                return (q, t) if t else None
        if sg * (s.c[q] - level) < 0:
            return None  # closed back inside: a breakout failure, no BPB
        down = (s.c[q] < s.c[q - 1]) if sg > 0 else (s.c[q] > s.c[q - 1])
        if down:
            lwp = s.h[q] if sg > 0 else s.l[q]
        if lwp is not None:
            ext = (min(ext, s.l[q]) if ext is not None else s.l[q]) if sg > 0 else (max(ext, s.h[q]) if ext is not None else s.h[q])
    return None


def run_symbol(inst: str, s: Series, sig: pd.DataFrame, breadth: dict):
    st, SH1, SH2, SL1, SL2, iSL1, iSH1 = structure(s)
    out = []
    win_lo = np.searchsorted(s.ct, FROM_MS)

    def rec(setup, k, sg, q, t, extra=None):
        if t is None:
            return
        day = int(s.ct[k] // DAY)
        out.append({**t, "setup": setup, "instrument": inst, "signal_at": int(s.ct[k]), "k": k, "fill_bar": q,
                    "situation": situation(st[k], sg), "state": st[k], "breadth": breadth.get(day, np.nan), **(extra or {})})

    # breakout and bpb from the stored trend@1.0.0 signals (same bars the runner saw)
    for r in sig.itertuples():
        k = s.by_close.get(int(r.bar_close_time))
        if k is None:
            continue
        sg = 1.0 if r.side == "long" else -1.0
        rec("breakout", k, sg, k + 1, gen_breakout(s, k, sg))
        lv = r.channelHigh if sg > 0 else r.channelLow
        res = gen_bpb(s, k, sg, lv)
        if res:
            rec("bpb", k, sg, res[0], res[1])

    n = len(s.c)
    for sg in (1.0, -1.0):
        # ---- pb: one attempt per trend leg (leg high = highest high since the last swing low)
        used_leg = set()
        pend = None  # dict(lwp, ext, start, leg_hi, leg_id)
        # ---- tst / bof pending orders
        tpend = None
        bpend = None
        brk = None  # bof breakout state: (level, bar, ext)
        for q in range(max(win_lo, 25), n - 1):
            a = s.atr[q]
            if not a > 0:
                continue
            # ---------------- PB
            if pend is not None:
                f = stop_fill(s, q, pend["lwp"], sg)
                if f is not None:
                    px, j, gapped = f
                    stop = pend["ext"] - sg * BUF * pend["a"]
                    t1 = pend["leg_hi"] - sg * 0.1 * pend["a"]
                    if sg * (px - stop) > 0 and sg * (t1 - px) >= sg * (px - stop):
                        t = manage(s, q, j, px, stop, sg, t1, None, True, 10, not gapped, TO_MS)
                        rec("pb", pend["k"], sg, q, t)
                    used_leg.add(pend["leg_id"])
                    pend = None
                elif q - pend["start"] >= 10 or (sg * (s.l[q] if sg > 0 else s.h[q]) <= sg * pend["swing"]):
                    used_leg.add(pend["leg_id"])
                    pend = None
            if situation(st[q], sg) == "with" and iSL1[q] >= 0:
                i0 = iSL1[q] if sg > 0 else int(iSH1[q])
                if i0 >= 0:
                    seg_h = s.h[i0:q + 1] if sg > 0 else s.l[i0:q + 1]
                    leg_hi = seg_h.max() if sg > 0 else seg_h.min()
                    leg_id = (i0, round(float(leg_hi), 12))
                    down = (s.c[q] < s.c[q - 1]) if sg > 0 else (s.c[q] > s.c[q - 1])
                    swing = SL1[q] if sg > 0 else SH1[q]
                    if down and leg_id not in used_leg and sg * (leg_hi - s.c[q]) > 0:
                        lw = s.h[q] if sg > 0 else s.l[q]
                        ex = s.l[q] if sg > 0 else s.h[q]
                        if pend is None or pend["leg_id"] != leg_id:
                            pend = dict(lwp=lw, ext=ex, start=q, leg_hi=leg_hi, leg_id=leg_id, swing=swing, a=a, k=q)
                        else:
                            pend.update(lwp=lw, ext=min(pend["ext"], ex) if sg > 0 else max(pend["ext"], ex))
                    elif pend is not None:
                        pend["ext"] = min(pend["ext"], s.l[q]) if sg > 0 else max(pend["ext"], s.h[q])
            # ---------------- TST in a range
            if tpend is not None:
                f = stop_fill(s, q, tpend["lwp"], sg)
                if f is not None:
                    px, j, gapped = f
                    stop = tpend["ext"] - sg * BUF * tpend["a"]
                    t1, t2 = tpend["mid"], tpend["top"]
                    if sg * (px - stop) > 0 and sg * (t1 - px) >= sg * (px - stop):
                        t = manage(s, q, j, px, stop, sg, t1, t2, False, 10, not gapped, TO_MS)
                        rec("tst", tpend["k"], sg, q, t)
                    tpend = None
                elif q - tpend["start"] >= 3:
                    tpend = None
            if st[q] == "range" and not np.isnan(SH1[q]):
                top = max(SH1[q], SH2[q]) if sg > 0 else min(SL1[q], SL2[q])
                bot = min(SL1[q], SL2[q]) if sg > 0 else max(SH1[q], SH2[q])
                ext_q = s.l[q] if sg > 0 else s.h[q]
                tests = sg * (ext_q - bot) <= BUF * a and sg * (s.c[q] - bot) >= -BUF * a
                approach = sg * (s.c[q - 5] - s.c[q]) / a  # how far price fell into support (long case)
                if tests and approach < 1.5 and sg * (top - bot) > 0:
                    lw = s.h[q] if sg > 0 else s.l[q]
                    if tpend is None:
                        tpend = dict(lwp=lw, ext=min(ext_q, bot) if sg > 0 else max(ext_q, bot), start=q, a=a, k=q,
                                     mid=(top + bot) / 2, top=top - sg * 0.1 * a)
                    else:
                        tpend.update(lwp=min(tpend["lwp"], lw) if sg > 0 else max(tpend["lwp"], lw),
                                     ext=min(tpend["ext"], ext_q) if sg > 0 else max(tpend["ext"], ext_q))
            # ---------------- BOF at the last swing low (long) / high (short)
            if bpend is not None:
                f = stop_fill(s, q, bpend["lwp"], sg)
                if f is not None:
                    px, j, gapped = f
                    stop = bpend["ext"] - sg * BUF * bpend["a"]
                    t1 = bpend["t1"]
                    if sg * (px - stop) > 0 and sg * (t1 - px) >= sg * (px - stop):
                        t = manage(s, q, j, px, stop, sg, t1, None, True, 10, not gapped, TO_MS)
                        rec("bof", bpend["k"], sg, q, t, {"bof_state": bpend["state"]})
                    bpend = None
                elif q - bpend["start"] >= 3:
                    bpend = None
            lvl = SL1[q - 1] if sg > 0 else SH1[q - 1]
            if brk is None and not np.isnan(lvl) and sg * (s.c[q] - lvl) < 0 and sg * (s.c[q - 1] - lvl) >= 0:
                if situation(st[q - 1], sg) != "against":  # no counter-trend BOF against a steady trend
                    brk = dict(level=lvl, bar=q, ext=s.l[q] if sg > 0 else s.h[q], t1=SH1[q - 1] if sg > 0 else SL1[q - 1],
                               state=situation(st[q - 1], sg))
            elif brk is not None:
                brk["ext"] = min(brk["ext"], s.l[q]) if sg > 0 else max(brk["ext"], s.h[q])
                if sg * (s.c[q] - brk["level"]) > 0:
                    if bpend is None and not np.isnan(brk["t1"]):
                        bpend = dict(lwp=s.h[q] if sg > 0 else s.l[q], ext=brk["ext"], start=q, a=a, k=q,
                                     t1=brk["t1"] - sg * 0.1 * a, state=brk["state"])
                    brk = None
                elif q - brk["bar"] >= 3:
                    brk = None
    return out


# ---------------------------------------------------------------- portfolio and stats
def portfolio(T: pd.DataFrame, K: int | None = None, seed: int | None = None, priority: dict | None = None) -> pd.DataFrame:
    """one position per symbol across setups; entries in fill order; optional heat cap K per side and 6 entries/day"""
    T = T.assign(o=np.random.default_rng(seed).random(len(T)) if seed is not None else 0.0,
                 pr=T.setup.map(priority or {}).fillna(9))
    T = T.sort_values(["opened_at", "pr", "o", "instrument"])
    open_, per_day, keep = {}, {}, []
    for r in T.itertuples():
        t = int(r.opened_at)
        for kk in [kk for kk, v in open_.items() if v[1] <= t]:
            del open_[kk]
        if r.instrument in open_:
            continue
        if K is not None and (sum(1 for v in open_.values() if v[0] == r.side) >= K or per_day.get(t // DAY, 0) >= 6):
            continue
        per_day[t // DAY] = per_day.get(t // DAY, 0) + 1
        open_[r.instrument] = (r.side, int(r.exit_at))
        keep.append(r.Index)
    return T.loc[keep].drop(columns=["o", "pr"])


def stats(tr: pd.DataFrame, closes, n_trials: int, lo_ms=FROM_MS, hi_ms=TO_MS) -> dict:
    tr = tr[(tr.opened_at >= lo_ms) & (tr.opened_at <= hi_ms)]
    if len(tr) < 20:
        return dict(n=len(tr))
    dr = daily_r(tr, closes, lo_ms, hi_ms)
    sr = dr.mean() / dr.std(ddof=1) if dr.std(ddof=1) > 0 else np.nan
    m = dr - dr.mean()
    m2, m3, m4 = (m ** 2).mean(), (m ** 3).mean(), (m ** 4).mean()
    p, _ = dsr(sr, len(dr), m3 / m2 ** 1.5, m4 / m2 ** 2, n_trials)
    x = tr.net_r.to_numpy()
    return dict(n=len(tr), sum_net=x.sum(), mean=x.mean(), t=x.mean() / (x.std(ddof=1) / math.sqrt(len(x))),
                gross=tr.gross_r.mean(), cost=(tr.fee_r + tr.slip_r + tr.fund_r).mean(), mean_2x=tr.net_r2x.mean(),
                win=(x > 0).mean(), sr_annual=sr * math.sqrt(365), dsr=p, n_trials=n_trials)


if __name__ == "__main__":
    import sqlite3
    from common import BT, RUNS
    S = pickle.loads((OUT / "series_trend.pkl").read_bytes())
    closes = {k: (v.d_ct, v.d_c) for k, v in S.items()}
    mk = pd.read_parquet(OUT / "market_daily.parquet")
    breadth = mk["breadth200"].to_dict()
    bt = sqlite3.connect(f"file:{BT / RUNS['trend'] / 'backtest.db'}?mode=ro", uri=True)
    sig = pd.read_sql_query("SELECT symbol, side, bar_close_time, payload_json FROM signals ORDER BY bar_close_time", bt)
    f = pd.json_normalize(sig.payload_json.map(lambda x: json.loads(x)["features"]))
    sig = pd.concat([sig.drop(columns="payload_json"), f], axis=1)
    rows = []
    for i, (inst, s) in enumerate(S.items()):
        rows += run_symbol(inst, s, sig[sig.symbol == inst], breadth)
        if i % 25 == 0:
            print("symbols", i, "trades", len(rows), flush=True)
    T = pd.DataFrame(rows)
    T = T[(T.signal_at >= FROM_MS) & (T.signal_at <= TO_MS)]
    T["crowded_long"] = (T.side == "long") & (T.breadth > 0.6)
    T["period"] = np.where(T.opened_at < SPLIT_MS, "2021-23", "2024-26")
    T.to_parquet(OUT / "ytc_trades.parquet")

    # validation: breakout through the new manager with the runner's one-position rule should match trend@1.0.0
    b = portfolio(T[T.setup == "breakout"])
    print("breakout via manager:", len(b), "trades, mean", round(b.net_r.mean(), 4), "(runner: 982, +0.098)", flush=True)

    # setup x situation x period, each candidate on its own (no portfolio interaction)
    tab = []
    for keys, d in T.groupby(["setup", "situation", "period"]):
        x = d.net_r
        tab.append(dict(setup=keys[0], situation=keys[1], period=keys[2], n=len(d), mean=x.mean(),
                        t=x.mean() / (x.std(ddof=1) / math.sqrt(len(x))) if len(x) > 2 else np.nan,
                        gross=d.gross_r.mean(), cost=(d.fee_r + d.slip_r + d.fund_r).mean(), win=(x > 0).mean(),
                        t1_rate=d.t1_hit.mean(), crowded_long_mean=d[d.crowded_long].net_r.mean()))
    for keys, d in T.groupby(["setup", "period"]):
        x = d.net_r
        tab.append(dict(setup=keys[0], situation="all", period=keys[1], n=len(d), mean=x.mean(),
                        t=x.mean() / (x.std(ddof=1) / math.sqrt(len(x))), gross=d.gross_r.mean(),
                        cost=(d.fee_r + d.slip_r + d.fund_r).mean(), win=(x > 0).mean(), t1_rate=d.t1_hit.mean(),
                        crowded_long_mean=d[d.crowded_long].net_r.mean()))
    TAB = pd.DataFrame(tab).sort_values(["setup", "situation", "period"])
    TAB.to_csv(TABLES / "ytc_setups.csv", index=False, float_format="%.4f")
    pd.set_option("display.width", 250)
    print(TAB.round(3).to_string(), flush=True)

    # portfolios. n_trials counts every configuration scored here plus trend's two earlier trials.
    book = ((T.setup.isin(["pb", "bpb"]) & (T.situation == "with")) | ((T.setup == "tst") & (T.situation == "range"))
            | ((T.setup == "bof") & T.situation.isin(["range", "with"])))
    configs = {
        "trend@1.0.0 (breakout)": T.setup == "breakout",
        "trend + crowded gate": (T.setup == "breakout") & ~T.crowded_long,
        "book routing, all setups": book,
        "book routing + crowded gate": book & ~T.crowded_long,
        "book routing + trend, crowded gate": (book | (T.setup == "breakout")) & ~T.crowded_long,
    }
    N = 2 + 5 + len(configs)  # earlier trend trials, 5 setups scored alone, these portfolios
    prio = {"breakout": 0, "bpb": 1, "pb": 2, "bof": 3, "tst": 4}
    P = []
    for name, m in configs.items():
        for K in (None, 4):
            seeds = [None] if K is None else list(range(20))
            res = []
            for sd in seeds:
                pt = portfolio(T[m], K, sd, prio)
                for per, lo, hi in (("all", FROM_MS, TO_MS), ("2021-23", FROM_MS, SPLIT_MS - 1), ("2024-26", SPLIT_MS, TO_MS)):
                    res.append({"config": name, "K": K or 0, "seed": -1 if sd is None else sd, "period": per,
                                **stats(pt, closes, N, lo, hi)})
            R = pd.DataFrame(res)
            agg = R.groupby(["config", "K", "period"]).median(numeric_only=True).reset_index()
            P.append(agg)
            print(agg[["config", "K", "period", "n", "mean", "t", "sr_annual", "dsr"]].round(3).to_string(header=False), flush=True)
    PT = pd.concat(P, ignore_index=True)
    PT.to_csv(TABLES / "ytc_portfolios.csv", index=False, float_format="%.4f")
    print(PT[["config", "K", "period", "n", "sum_net", "mean", "t", "gross", "cost", "sr_annual", "dsr", "n_trials"]].round(3).to_string())
