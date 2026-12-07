"""Why candle / price-action signals lose on 4h and 1d crypto perps (diagnostic only: no family version, no gate).

Part A, pattern_4h@1.0.0's own signals (72k level rejections in backtest.db):
  - how often it fires, the directional move after the signal (next open -> close h bars later, in ATR(signal)),
    the same move after every bar of the same symbol (the baseline), and the round-trip cost in ATR;
  - splits by level timeframe, level touches, candle shape (wick share, close position, bar range) and trend.
Part B, textbook candle patterns the families never computed (pin bar, engulfing), on every 4h and 1d bar of the
  cached perp_core series, traded the textbook way:
  - entry: the next open ("market"), or a stop order one tick past the pattern bar valid for one bar ("confirm");
  - stop: 0.1 ATR beyond the pattern bar's extreme (the structural stop), target 2 R (limit), else exit at the close
    after H bars (4h: 12 bars = 2 days, 1d: 10 bars);
  - context: location (the bar tests the 20-bar low / high within 0.25 ATR) and trend (EMA50 vs EMA200 of closes);
  - placebo: the same symbol, side, stop distance in ATR and exit rule at a random bar.
Costs as sim.py: taker 0.05% + 7 bps a side on market/stop fills; a target is a maker limit (0.02%, no slippage);
funding charged. In the fill hour of a confirm entry the stop counts only if that hour closes beyond it.
Events overlap (no one-position rule): CIs are day-block bootstraps, read them as rough.
Writes tables/pa_signal_info.csv, tables/pa_signal_splits.csv, tables/pa_textbook.csv.
"""
from __future__ import annotations

import json
import pickle
import sqlite3
import sys

import numpy as np
import pandas as pd

from common import BT, DAY, FROM_MS, OUT, RUNS, TABLES, TO_MS, block_ci
from sim import FEE_MAKER, FEE_TAKER, SLIP, Series, fund_sum

COST_RT = 2 * FEE_TAKER + 2 * SLIP
rng = np.random.default_rng(7)


def ema(x: np.ndarray, n: int) -> np.ndarray:
    return pd.Series(x).ewm(span=n, adjust=False).mean().to_numpy()


def fwd(s: Series, k: np.ndarray, h: int, sg: np.ndarray) -> np.ndarray:
    """directional move from the next open to the close h bars after the signal, in ATR(signal)"""
    out = np.full(len(k), np.nan)
    ok = k + h <= s.last
    kk = k[ok]
    out[ok] = sg[ok] * (s.c[kk + h] - s.o[kk + 1]) / s.atr[kk]
    return out


# ---------------------------------------------------------------- Part A: pattern_4h's own signals
def part_a():
    S = pickle.loads((OUT / "series_pattern_4h.pkl").read_bytes())
    bt = sqlite3.connect(f"file:{BT / RUNS['pattern_4h'] / 'backtest.db'}?mode=ro", uri=True)
    sig = pd.read_sql_query("SELECT symbol, side, bar_close_time, payload_json FROM signals", bt)
    p = sig.payload_json.map(json.loads)
    f = pd.json_normalize(p.map(lambda x: x["features"]))
    sig = pd.concat([sig.drop(columns="payload_json"), f, p.map(lambda x: x["reason"]).rename("reason")], axis=1)
    sig["level_tf"] = sig.reason.str.split("_").str[-1]
    sig["level_kind"] = sig.reason.str.split("_").str[2]
    H = (1, 3, 6, 18)
    rows, base = [], []
    for inst, g in sig.groupby("symbol"):
        s = S.get(inst)
        if s is None:
            continue
        k = np.array([s.by_close.get(int(t), -1) for t in g.bar_close_time])
        g = g[k >= 0].copy()
        k = k[k >= 0]
        ok = (k + 1 <= s.last) & (s.atr[k] > 0)
        g, k = g[ok].copy(), k[ok]
        sg = np.where(g.side == "long", 1.0, -1.0)
        for h in H:
            g[f"f{h}"] = fwd(s, k, h, sg)
        g["cost_atr"] = COST_RT * s.c[k] / s.atr[k]
        e50, e200 = ema(s.c, 50), ema(s.c, 200)
        up = (e50[k] > e200[k]) & (k >= 200)
        g["trend"] = np.where(k < 200, "warmup", np.where(up == (sg > 0), "with", "against"))
        rng_ = (g.high - g.low).to_numpy()
        g["range_atr"] = rng_ / s.atr[k]
        # rejection wick on the signal side (lower for a long), close position in the bar from the signal side
        wick = np.where(sg > 0, np.minimum(g.open, g.close) - g.low, g.high - np.maximum(g.open, g.close))
        g["wick_share"] = np.where(rng_ > 0, wick / rng_, np.nan)
        g["close_pos"] = np.where(rng_ > 0, np.where(sg > 0, g.close - g.low, g.high - g.close) / rng_, np.nan)
        g["day"] = (g.bar_close_time // DAY).astype(int)
        rows.append(g)
        # baseline: every bar of the symbol in the window, both sides
        kb = np.where((s.ct >= FROM_MS) & (s.ct <= TO_MS) & (s.atr > 0))[0]
        kb = kb[kb + 1 <= s.last]
        for side, sgn in (("long", 1.0), ("short", -1.0)):
            b = {"symbol": inst, "side": side, "bars": len(kb)}
            for h in H:
                b[f"f{h}"] = np.nanmean(fwd(s, kb, h, np.full(len(kb), sgn)))
            b["cost_atr"] = float(np.median(COST_RT * s.c[kb] / s.atr[kb]))
            base.append(b)
    A = pd.concat(rows, ignore_index=True)
    B = pd.DataFrame(base)
    A = A.merge(B[["symbol", "side"] + [f"f{h}" for h in H]].rename(columns={f"f{h}": f"b{h}" for h in H}), on=["symbol", "side"])
    for h in H:
        A[f"x{h}"] = A[f"f{h}"] - A[f"b{h}"]

    def summ(d: pd.DataFrame, label: dict) -> dict:
        r = {**label, "n": len(d)}
        for h in H:
            x = d[f"x{h}"].dropna()
            r[f"raw_{h}"] = d[f"f{h}"].mean()
            r[f"excess_{h}"] = x.mean()
        x = d.dropna(subset=["x6"])
        lo, hi = block_ci(x.day.to_numpy(), x.x6.to_numpy(), 2000)
        r["excess_6_ci_lo"], r["excess_6_ci_hi"] = lo, hi
        r["cost_atr_median"] = d.cost_atr.median()
        return r

    info = [summ(A, {"cut": "all"})] + [summ(d, {"cut": f"side={s}"}) for s, d in A.groupby("side")]
    nb = B.groupby("side").bars.sum()
    for r in info:  # every bar can fire either side: rate per 100 symbol-bars
        r["fires_per_100_bars"] = r["n"] / nb["long"] * 100
    pd.DataFrame(info).to_csv(TABLES / "pa_signal_info.csv", index=False, float_format="%.4f")
    print(pd.DataFrame(info).to_string(), flush=True)

    A["touches_b"] = pd.cut(A.touches, [-1, 0, 2, 5, 1e9], labels=["0", "1-2", "3-5", "6+"]).astype(str)
    A["wick_b"] = pd.cut(A.wick_share, [-0.01, 0.33, 0.5, 0.66, 1.01], labels=["<33%", "33-50%", "50-66%", ">66%"]).astype(str)
    A["closepos_b"] = pd.cut(A.close_pos, [-0.01, 0.5, 0.75, 1.01], labels=["bottom half", "50-75%", "top quarter"]).astype(str)
    A["range_b"] = pd.cut(A.range_atr, [0, 0.75, 1.25, 2, 1e9], labels=["<0.75", "0.75-1.25", "1.25-2", ">2"]).astype(str)
    sp = []
    for col in ("level_tf", "level_kind", "touches_b", "wick_b", "closepos_b", "range_b", "trend"):
        for (side, v), d in A.groupby(["side", col]):
            if len(d) >= 200:
                sp.append(summ(d, {"split": col, "side": side, "value": v}))
    # the best textbook-looking subset: strong wick, close near the extreme, with the trend, at a 1d/1w level
    best = A[(A.wick_share > 0.5) & (A.close_pos > 0.75) & (A.trend == "with") & A.level_tf.isin(["1d", "1w"])]
    for side, d in best.groupby("side"):
        sp.append(summ(d, {"split": "textbook subset", "side": side, "value": "wick>50%, close top 25%, with trend, 1d/1w level"}))
    SP = pd.DataFrame(sp)
    SP.to_csv(TABLES / "pa_signal_splits.csv", index=False, float_format="%.4f")
    print(SP[["split", "side", "value", "n", "excess_1", "excess_6", "excess_18", "excess_6_ci_lo", "excess_6_ci_hi", "cost_atr_median"]].to_string(), flush=True)


# ---------------------------------------------------------------- Part B: textbook patterns, textbook execution
def patterns(s: Series):
    o, h, l, c, a = s.o, s.h, s.l, s.c, s.atr
    rg = h - l
    body = np.abs(c - o)
    lw = np.minimum(o, c) - l
    uw = h - np.maximum(o, c)
    po, pc = np.r_[np.nan, o[:-1]], np.r_[np.nan, c[:-1]]
    big = rg >= 0.8 * a
    pin_l = big & (lw >= 0.6 * rg) & (body <= 0.33 * rg) & (np.minimum(o, c) >= l + 0.66 * rg)
    pin_s = big & (uw >= 0.6 * rg) & (body <= 0.33 * rg) & (np.maximum(o, c) <= l + 0.34 * rg)
    eng_l = (pc < po) & (c > o) & (o <= pc) & (c >= po) & (body >= 0.5 * a)
    eng_s = (pc > po) & (c < o) & (o >= pc) & (c <= po) & (body >= 0.5 * a)
    low20 = pd.Series(l).shift(1).rolling(20).min().to_numpy()
    high20 = pd.Series(h).shift(1).rolling(20).max().to_numpy()
    at_sup = l <= low20 + 0.25 * a
    at_res = h >= high20 - 0.25 * a
    e50, e200 = ema(c, 50), ema(c, 200)
    up = e50 > e200
    return {"pin": (pin_l, pin_s), "engulf": (eng_l, eng_s)}, (at_sup, at_res), up


def trade(s: Series, k: int, sg: float, entry: str, dist_atr: float | None, tgt_r: float, hmax: int):
    """one textbook trade from the pattern bar k; returns None when the confirm order does not fill"""
    e = k + 1
    if e > s.last or s.ot[e] != s.ct[k] + 1 or not s.atr[k] > 0:
        return None
    a = s.atr[k]
    ext = s.l[k] if sg > 0 else s.h[k]
    j0 = None
    if entry == "market":
        px = s.o[e]
    else:
        trig = s.h[k] if sg > 0 else s.l[k]
        if (s.h[e] < trig) if sg > 0 else (s.l[e] > trig):
            return None
        px = max(s.o[e], trig) if sg > 0 else min(s.o[e], trig)
        a1 = np.searchsorted(s.p_ot, s.ot[e], "left")
        b1 = np.searchsorted(s.p_ot, s.ct[e], "right")
        for j in range(a1, b1):
            if (s.p_h[j] >= trig) if sg > 0 else (s.p_l[j] <= trig):
                j0 = j
                break
    dist = dist_atr * a if dist_atr is not None else sg * (px - ext) + 0.1 * a
    if not dist > 0:
        return None
    stop = px - sg * dist
    tgt = px + sg * tgt_r * dist
    end = min(e + hmax - 1, s.last)

    def done(xp, at, reason, maker=False):
        ef = px * (1 + sg * SLIP)
        xf = xp if maker else xp * (1 - sg * SLIP)
        fee = FEE_TAKER * ef + (FEE_MAKER if maker else FEE_TAKER) * xf
        slip = abs(ef - px) + abs(xf - xp)
        fnd = sg * fund_sum(s, int(s.ot[e]), int(at))
        g = sg * (xp - px)
        return g / dist, (fee + slip + fnd) / dist, reason, dist / px

    for d in range(e, end + 1):
        hs = (s.l[d] <= stop) if sg > 0 else (s.h[d] >= stop)
        ht = (s.h[d] >= tgt) if sg > 0 else (s.l[d] <= tgt)
        if hs or ht:
            a1 = np.searchsorted(s.p_ot, s.ot[d], "left")
            b1 = np.searchsorted(s.p_ot, s.ct[d], "right")
            if d == e and j0 is not None:
                a1 = j0
            for j in range(a1, b1):
                st = (s.p_l[j] <= stop) if sg > 0 else (s.p_h[j] >= stop)
                if j == j0 and st:  # fill hour: the stop counts only if the hour closes beyond it
                    nxt = s.p_o[j + 1] if j + 1 < len(s.p_o) else s.c[d]
                    st = (nxt <= stop) if sg > 0 else (nxt >= stop)
                tg = (s.p_h[j] >= tgt) if sg > 0 else (s.p_l[j] <= tgt)
                if st:
                    gap = (s.p_o[j] <= stop) if sg > 0 else (s.p_o[j] >= stop)
                    return done(s.p_o[j] if gap and j != j0 else stop, s.p_ot[j], "stop")
                if tg:
                    gap = (s.p_o[j] >= tgt) if sg > 0 else (s.p_o[j] <= tgt)
                    return done(s.p_o[j] if gap and j != j0 else tgt, s.p_ot[j], "target", maker=not gap)
            if hs and (d != e or j0 is None) and a1 >= b1:
                return done(stop, s.ot[d], "stop")
    return done(s.c[end], s.ct[end], "time")


def part_b(tf: str, pkl: str, hmax: int):
    S = pickle.loads((OUT / pkl).read_bytes())
    out = []
    for n_i, (inst, s) in enumerate(S.items()):
        if len(s.ct) < 260:
            continue
        pats, (at_sup, at_res), up = patterns(s)
        win = (s.ct >= FROM_MS) & (s.ct <= TO_MS) & (s.atr > 0) & (np.arange(len(s.ct)) >= 200)
        cand = np.where(win)[0]
        for pname, (pl, ps) in pats.items():
            for side, mask, loc in (("long", pl, at_sup), ("short", ps, at_res)):
                sg = 1.0 if side == "long" else -1.0
                for k in np.where(mask & win)[0]:
                    ctx_loc = bool(loc[k])
                    ctx_tr = "with" if bool(up[k]) == (sg > 0) else "against"
                    base = {"tf": tf, "pattern": pname, "side": side, "symbol": inst, "day": int(s.ct[k] // DAY),
                            "at_level": ctx_loc, "trend": ctx_tr}
                    for entry in ("market", "confirm"):
                        t = trade(s, int(k), sg, entry, None, 2.0, hmax)
                        if t is None:
                            out.append({**base, "entry": entry, "filled": False})
                            continue
                        g, c, why, dist_pct = t
                        dist_atr = dist_pct * (s.o[k + 1]) / s.atr[k]
                        rec = {**base, "entry": entry, "filled": True, "gross_r": g, "cost_r": c, "net_r": g - c,
                               "exit": why, "stop_pct": dist_pct, "stop_atr": dist_atr}
                        # placebo: same symbol, side, stop distance in ATR, exit rule, at a random bar
                        kp = int(rng.choice(cand))
                        tp = trade(s, kp, sg, "market", dist_atr, 2.0, hmax)
                        if tp is not None:
                            rec["placebo_net_r"] = tp[0] - tp[1]
                            rec["placebo_gross_r"] = tp[0]
                        out.append(rec)
        if n_i % 50 == 0:
            print(tf, n_i, len(out), flush=True)
    return pd.DataFrame(out)


def summarise_b(D: pd.DataFrame) -> pd.DataFrame:
    rows = []
    D = D.copy()
    D["ctx"] = np.where(D.at_level & (D.trend == "with"), "at level, with trend",
               np.where(D.at_level, "at level, against trend", np.where(D.trend == "with", "no level, with trend", "no level, against trend")))
    for keys, d in D.groupby(["tf", "pattern", "entry", "ctx"]):
        f = d[d.filled]
        if len(f) < 100:
            continue
        lo, hi = block_ci(f.day.to_numpy(), f.net_r.to_numpy(), 2000)
        rows.append(dict(zip(["tf", "pattern", "entry", "context"], keys), n_signals=len(d), fill_rate=len(f) / len(d), n=len(f),
                         gross_r=f.gross_r.mean(), cost_r=f.cost_r.mean(), net_r=f.net_r.mean(), net_ci_lo=lo, net_ci_hi=hi,
                         placebo_gross_r=f.placebo_gross_r.mean(), placebo_net_r=f.placebo_net_r.mean(),
                         edge_vs_placebo_gross=f.gross_r.mean() - f.placebo_gross_r.mean(),
                         win=(f.net_r > 0).mean(), target_share=(f.exit == "target").mean(),
                         stop_pct_median=f.stop_pct.median() * 100, stop_atr_median=f.stop_atr.median()))
    for keys, d in D[D.filled].groupby(["tf", "pattern", "entry"]):
        lo, hi = block_ci(d.day.to_numpy(), d.net_r.to_numpy(), 2000)
        rows.append(dict(zip(["tf", "pattern", "entry"], keys), context="all", n_signals=int((D.tf == keys[0]).sum()), fill_rate=np.nan,
                         n=len(d), gross_r=d.gross_r.mean(), cost_r=d.cost_r.mean(), net_r=d.net_r.mean(), net_ci_lo=lo, net_ci_hi=hi,
                         placebo_gross_r=d.placebo_gross_r.mean(), placebo_net_r=d.placebo_net_r.mean(),
                         edge_vs_placebo_gross=d.gross_r.mean() - d.placebo_gross_r.mean(), win=(d.net_r > 0).mean(),
                         target_share=(d.exit == "target").mean(), stop_pct_median=d.stop_pct.median() * 100, stop_atr_median=d.stop_atr.median()))
    return pd.DataFrame(rows).sort_values(["tf", "pattern", "entry", "context"])


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else "all"
    if what in ("a", "all"):
        part_a()
    if what in ("b", "all"):
        parts = []
        for tf, pkl, hmax in (("1d", "series_trend.pkl", 10), ("4h", "series_pattern_4h.pkl", 12)):
            D = part_b(tf, pkl, hmax)
            D.to_parquet(OUT / f"pa_textbook_{tf}.parquet")
            parts.append(D)
        T = summarise_b(pd.concat(parts, ignore_index=True))
        T.to_csv(TABLES / "pa_textbook.csv", index=False, float_format="%.4f")
        print(T.to_string(), flush=True)
