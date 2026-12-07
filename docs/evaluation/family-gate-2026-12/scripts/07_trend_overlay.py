"""Robustness of trend@1.0.0 (and trend + crowded-long gate) under the risk engine's heat cap:
- the cap K (positions per direction) from 3 to 8 and no cap;
- which signals win at the same close: 50 random tie-break orders (the desk's order at a close is not alphabetical);
- the placebo (sim.py replica of ledger placebo.ts: same symbol and side, entry 1-30 bars after the signal, same exits,
  200 repeats) and beta-adjusted alpha (OLS + Newey-West, the ledger's spec) for the capped trade set, both against
  the ledger's benchmark (BTCUSDT closes, 0 where missing, i.e. before 2025-07-22) and against the perp_core index.
Writes tables/trend_overlay.csv and tables/trend_overlay_gate.csv.
"""
from __future__ import annotations

import math
import pickle
import sqlite3

import numpy as np
import pandas as pd

from common import BT, DAY, FROM_MS, OUT, RUNS, TABLES, TO_MS, candles, market
from sim import Exit, daily_r, gate, simulate

mk = pd.read_parquet(OUT / "market_daily.parquet")
S = pickle.loads((OUT / "series_trend.pkl").read_bytes())
closes = {k: (v.d_ct, v.d_c) for k, v in S.items()}
bt = sqlite3.connect(f"file:{BT / RUNS['trend'] / 'backtest.db'}?mode=ro", uri=True)
SIG = pd.read_sql_query("SELECT symbol, side, bar_close_time FROM signals", bt)
SIG["day"] = SIG.bar_close_time // DAY
SIG = SIG.join(mk[["breadth200"]], on="day")
EX = Exit(stop=3.0, trail=3.0)
memo = {}


def sim(inst, k, side):
    key = (inst, k, side)
    if key not in memo:
        memo[key] = simulate(S[inst], k, side, EX, TO_MS)
    return memo[key]


def run(sigs, K, seed=None, crowded=False):
    s = sigs[~((sigs.side == "long") & (sigs.breadth200 > 0.6))] if crowded else sigs
    s = s.assign(o=np.random.default_rng(seed).random(len(s)) if seed is not None else 0.0).sort_values(["bar_close_time", "o", "symbol"])
    open_, per_day, out = {}, {}, []
    for r in s.itertuples():
        c = int(r.bar_close_time)
        for k in [k for k, v in open_.items() if v[1] <= c]:
            del open_[k]
        if r.symbol in open_:
            continue
        if K is not None and (sum(1 for v in open_.values() if v[0] == r.side) >= K or per_day.get(c // DAY, 0) >= 6):
            continue
        k = S[r.symbol].by_close.get(c)
        t = sim(r.symbol, k, r.side) if k is not None else None
        if t is None:
            continue
        per_day[c // DAY] = per_day.get(c // DAY, 0) + 1
        out.append({**t, "signal_at": c, "instrument": r.symbol, "k": k})
        open_[r.symbol] = (r.side, t["exit_at"])
    return pd.DataFrame(out)


rows = []
for crowded in (False, True):
    for K in (None, 8, 6, 5, 4, 3):
        for seed in [None] + list(range(50)):
            if K is None and seed is not None:
                continue
            tr = run(SIG, K, seed, crowded)
            g = gate(tr, daily_r(tr, closes, FROM_MS, TO_MS), 2 if crowded else 1)
            rows.append({**{k: g[k] for k in ("n", "sum_net", "mean", "ci_lo", "mean_2x", "sr_annual", "dsr", "n_req", "n_trials")},
                         "K": K or 0, "seed": -1 if seed is None else seed, "crowded": crowded})
        sub = pd.DataFrame([r for r in rows if r["K"] == (K or 0) and r["crowded"] == crowded])
        print(f"crowded={crowded} K={K}: n {sub.n.median():.0f}  mean {sub['mean'].median():+.3f} [{sub['mean'].quantile(.1):+.3f},{sub['mean'].quantile(.9):+.3f}]  "
              f"ci_lo>0 {(sub.ci_lo > 0).mean():.2f}  SRa {sub.sr_annual.median():.3f} [{sub.sr_annual.quantile(.1):.3f},{sub.sr_annual.quantile(.9):.3f}]  "
              f"dsr>=.95 {(sub.dsr >= .95).mean():.2f} (median {sub.dsr.median():.3f})  2x>0 {(sub.mean_2x > 0).mean():.2f}  n>=nreq {(sub.n >= sub.n_req).mean():.2f}", flush=True)
R = pd.DataFrame(rows)
R.to_csv(TABLES / "trend_overlay.csv", index=False, float_format="%.4f")

# ---------- placebo and alpha for the K=4 set, the median seed by DSR
con = market()
btc = candles(con, "binance-usdm:BTCUSDT", "1d")
btc_c = dict(zip(btc.close_time, btc.close))
days = np.arange(FROM_MS // DAY, TO_MS // DAY + 1)
bench_btc = np.array([(btc_c[(d + 1) * DAY - 1] / btc_c[d * DAY - 1] - 1) if ((d + 1) * DAY - 1 in btc_c and d * DAY - 1 in btc_c) else 0.0 for d in days])
idx = mk["mkt_ret"].reindex(days).fillna(0).to_numpy()
bench_idx = np.expm1(idx)


def alpha(ret, x):
    """ledger stats.ts betaAlpha: OLS intercept x 365, Newey-West (Bartlett) se, lag floor(4 (T/100)^(2/9)), T/(T-2)"""
    y, x = np.asarray(ret, float), np.asarray(x, float)
    n = len(y)
    L = int(4 * (n / 100) ** (2 / 9))
    X = np.c_[np.ones(n), x]
    inv = np.linalg.inv(X.T @ X)
    b = inv @ X.T @ y
    e = y - X @ b
    Sm = (X * e[:, None]).T @ (X * e[:, None])
    for l in range(1, L + 1):
        w = 1 - l / (L + 1)
        G = (X[l:] * e[l:, None]).T @ (X[:-l] * e[:-l, None])
        Sm += w * (G + G.T)
    V = inv @ Sm @ inv * n / (n - 2)
    return b[0] * 365, b[0] / math.sqrt(V[0, 0]), b[1]


def placebo(tr, repeats=200, seed=1):
    rng = np.random.default_rng(seed)
    means = []
    for _ in range(repeats):
        s, n = 0.0, 0
        for r in tr.itertuples():
            ser = S[r.instrument]
            for _try in range(20):
                k = r.k + int(rng.integers(1, 31))
                if k > ser.last:
                    continue
                t = sim(r.instrument, k, r.side)
                if t is None:
                    continue
                s += t["net_r"]
                n += 1
                break
        means.append(s / n)
    means = np.array(means)
    return float((means < tr.net_r.mean()).mean() * 100), float(means.mean())


out = []
for crowded, K in ((False, None), (False, 6), (False, 4), (True, 4)):
    sub = R[(R.K == (K or 0)) & (R.crowded == crowded)]
    seed = int(sub.iloc[(sub.dsr - sub.dsr.median()).abs().argmin()].seed)
    tr = run(SIG, K, None if seed < 0 else seed, crowded)
    dr = daily_r(tr, closes, FROM_MS, TO_MS) * 0.005
    g = gate(tr, dr, 2 if crowded else 1)
    pp, pm = placebo(tr)
    a1, t1, b1 = alpha(dr, bench_btc)
    a2, t2, b2 = alpha(dr, bench_idx)
    o = {"crowded": crowded, "K": K or 0, "seed": seed, **{k: g[k] for k in ("n", "mean", "ci_lo", "mean_2x", "sr_annual", "dsr", "n_req", "n_trials")},
         "placebo_pctile": pp, "placebo_mean": pm, "alpha_ann_btc": a1, "t_alpha_btc": t1, "beta_btc": b1, "alpha_ann_index": a2, "t_alpha_index": t2, "beta_index": b2}
    out.append(o)
    print(o, flush=True)
pd.DataFrame(out).to_csv(TABLES / "trend_overlay_gate.csv", index=False, float_format="%.4f")
print("BTC benchmark days with a return:", int((bench_btc != 0).sum()), "of", len(days))
