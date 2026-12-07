"""Candidate versions and the risk-engine overlay, replayed through the runner replica (sim.py) across all symbols in
time order, so a filtered or heat-capped signal frees the symbol for its next signal exactly as the runner would.

- filters (each a new family version, +1 n_trials): read only values known at the signal close:
    crowded:  no new long when > 60% of that day's perp_core members close above their EMA 200 (breadth; needs a
              cross-sectional engine feature, analysis@1.1.0)
    mktvol:   no new long when the perp_core index's 30-day vol is in the top third of its trailing year
    symvol:   no new long when the symbol's ATR percentile (atrPctile180, an engine value today) is > 67
- overlay (risk engine, not a family version): heat cap of K open positions per direction (design: 3% heat at 0.5%
  risk with beta >= 1 -> K <= 6; alts' beta ~1.3-1.5 -> K ~ 4), at most 6 new entries per UTC day; for trend the
  design's volatility multiplier min(1, 25% / realised 90-day vol) weights the daily returns.

DSR is reported at the n_trials the new version would carry (trend 2, dow 3, htf_candle 2, confluence 2).
usage: python 06_candidates.py   -> tables/candidates.csv, data/.../cand_<family>_<name>.parquet
"""
from __future__ import annotations

import math
import pickle
import sqlite3

import numpy as np
import pandas as pd

from common import BT, DAY, FROM_MS, OUT, RUNS, TABLES, TEMPLATES, TO_MS
from sim import Exit, daily_r, gate, simulate

mk = pd.read_parquet(OUT / "market_daily.parquet")
ctx_cache = {}


def sym_ctx(S, fam):
    """per symbol: atrPctile180 at each daily close (1d frames) and realised 90-day vol"""
    if fam in ctx_cache:
        return ctx_cache[fam]
    from common import frames, market
    con = market()
    out = {}
    for inst, s in S.items():
        f = frames(con, inst, "1d", ["atrPctile180"])
        lr = np.diff(np.log(s.d_c))
        vol = pd.Series(np.r_[np.nan, lr]).rolling(90, min_periods=60).std().to_numpy() * math.sqrt(365)
        out[inst] = (dict(zip(f.close_time // DAY, f.atrPctile180)), dict(zip(s.d_ct // DAY, vol)))
    ctx_cache[fam] = out
    return out


def run(fam, S, sigs, ex: Exit, filt: set[str], heat: int | None, volmult: bool, ctx):
    sigs = sigs.copy()
    sigs["day"] = np.where(sigs.bar_close_time % DAY == DAY - 1, sigs.bar_close_time // DAY, sigs.bar_close_time // DAY - 1)
    sigs = sigs.join(mk[["breadth200", "mkt_vol_pctile"]], on="day")
    keep = np.ones(len(sigs), bool)
    lg = (sigs.side == "long").to_numpy()
    if "crowded" in filt:
        keep &= ~(lg & (sigs.breadth200 > 0.6).to_numpy())
    if "mktvol" in filt:
        keep &= ~(lg & (sigs.mkt_vol_pctile > 0.67).to_numpy())
    if "symvol" in filt:
        ap = np.array([ctx[i][0].get(d, np.nan) for i, d in zip(sigs.symbol, sigs.day)])
        keep &= ~(lg & (ap > 67))
    if "short_only" in filt:
        keep &= ~lg
    sigs = sigs[keep].sort_values(["bar_close_time", "symbol"])
    open_ = {}  # symbol -> (side, exit_at)
    entries_day = {}
    out = []
    for r in sigs.itertuples():
        c = int(r.bar_close_time)
        for k in [k for k, v in open_.items() if v[1] <= c]:
            del open_[k]
        if r.symbol in open_:
            continue
        if heat is not None:
            if sum(1 for v in open_.values() if v[0] == r.side) >= heat:
                continue
            d = (c + 1) // DAY
            if entries_day.get(d, 0) >= 6:
                continue
        s = S[r.symbol]
        k = s.by_close.get(c)
        if k is None:
            continue
        t = simulate(s, k, r.side, ex, TO_MS)
        if t is None:
            continue
        if heat is not None:
            d = (c + 1) // DAY
            entries_day[d] = entries_day.get(d, 0) + 1
        t["signal_at"] = c
        t["instrument"] = r.symbol
        t["w"] = min(1.0, 0.25 / ctx[r.symbol][1].get(r.day, np.nan)) if volmult and np.isfinite(ctx[r.symbol][1].get(r.day, np.nan)) else 1.0
        out.append(t)
        open_[r.symbol] = (r.side, t["exit_at"])
    return pd.DataFrame(out)


N_NEXT = {"trend": 2, "dow": 3, "htf_candle": 2, "confluence": 2}
CANDS = {
    "trend": [("base", set(), None, False), ("base+heat6", set(), 6, False), ("base+heat4", set(), 4, False),
              ("base+heat4+volmult", set(), 4, True),
              ("crowded", {"crowded"}, None, False), ("crowded+heat4", {"crowded"}, 4, False), ("crowded+heat4+volmult", {"crowded"}, 4, True),
              ("crowded+mktvol", {"crowded", "mktvol"}, None, False)],
    "dow": [("base", set(), None, False), ("base+heat4", set(), 4, False),
            ("crowded", {"crowded"}, None, False), ("crowded+mktvol", {"crowded", "mktvol"}, None, False),
            ("crowded+mktvol+heat4", {"crowded", "mktvol"}, 4, False), ("short_only", {"short_only"}, None, False)],
    "htf_candle": [("base", set(), None, False), ("base+heat4", set(), 4, False),
                   ("symvol", {"symvol"}, None, False), ("symvol+mktvol", {"symvol", "mktvol"}, None, False),
                   ("symvol+mktvol+heat4", {"symvol", "mktvol"}, 4, False), ("crowded+symvol+mktvol", {"crowded", "symvol", "mktvol"}, None, False)],
    "confluence": [("base", set(), None, False), ("crowded+mktvol", {"crowded", "mktvol"}, None, False),
                   ("crowded+mktvol+symvol", {"crowded", "mktvol", "symvol"}, None, False)],
}
EXITS = {"trend": [None], "dow": [None, Exit(stop=2.5, trail=3.0, max_bars=10)], "htf_candle": [None], "confluence": [None]}

rows = []
for fam, cands in CANDS.items():
    tpl = TEMPLATES[fam]
    S = pickle.loads((OUT / f"series_{fam}.pkl").read_bytes())
    closes = {k: (v.d_ct, v.d_c) for k, v in S.items()}
    bt = sqlite3.connect(f"file:{BT / RUNS[fam] / 'backtest.db'}?mode=ro", uri=True)
    sigs = pd.read_sql_query("SELECT symbol, side, bar_close_time FROM signals", bt)
    ctx = sym_ctx(S, fam)
    for ex in EXITS[fam]:
        ex = ex or Exit(stop=tpl["stop"], trail=tpl["trail"])
        tag = "" if ex.max_bars is None else "+time10d"
        for name, filt, heat, vm in cands:
            tr = run(fam, S, sigs, ex, filt, heat, vm, ctx)
            if vm:  # weight each trade's daily R by its volatility multiplier
                trw = tr.copy()
                for c in ("net_r", "fund_r"):
                    trw[c] = trw[c] * trw["w"]
                trw["dist"] = trw["dist"] / trw["w"]
                dr = daily_r(trw, closes, FROM_MS, TO_MS)
            else:
                dr = daily_r(tr, closes, FROM_MS, TO_MS)
            new_version = bool(filt) or bool(tag)  # the heat cap and vol multiplier are risk-engine rules, not a version
            g = gate(tr, dr, N_NEXT[fam] if new_version else N_NEXT[fam] - 1)
            yr = pd.to_datetime(tr.signal_at, unit="ms", utc=True).dt.year
            by = tr.groupby(yr).net_r.sum()
            x = tr.net_r.sort_values(ascending=False).to_numpy()
            k = max(1, len(x) // 100)
            g.update(family=fam, cand=name + tag, years_pos=int((by > 0).sum()), by_year=" ".join(f"{y % 100}:{v:+.0f}" for y, v in by.items()),
                     first_half=tr[yr <= 2023].net_r.mean(), second_half=tr[yr >= 2024].net_r.mean(), sum_ex_top1pct=x[k:].sum(),
                     ex_myx=tr[~tr.instrument.str.contains("MYX")].net_r.mean(), longs=int((tr.side == "long").sum()))
            rows.append(g)
            tr.to_parquet(OUT / f"cand_{fam}_{name}{tag}.parquet")
            print(f"{fam:10s} {name + tag:30s} n={g['n']:5d} net={g['sum_net']:7.1f} mean={g['mean']:+.4f} ci_lo={g['ci_lo']:+.4f} 2x={g['mean_2x']:+.4f} "
                  f"SRa={g['sr_annual']:.3f} dsr(N={g['n_trials']})={g['dsr']:.3f} nreq={g['n_req']} yrs+={g['years_pos']} [{g['by_year']}] "
                  f"h1={g['first_half']:+.3f} h2={g['second_half']:+.3f} exTop1%={g['sum_ex_top1pct']:+.1f} exMYX={g['ex_myx']:+.3f}", flush=True)

res = pd.DataFrame(rows)
res.to_csv(TABLES / "candidates.csv", index=False, float_format="%.4f")
