"""Replay each family's stored signals through sim.py under its own exit template (validation against the runner's
trades) and under a small set of exit variants; estimate every gate check except the placebo for each.

usage: python 02_variants.py <family> [<variant-set>]
Writes data/evaluation/family-gate-2026-12/variants_<family>.parquet (trades) and tables/variants_<family>.csv.
"""
from __future__ import annotations

import pickle
import sqlite3
import sys
import time

import pandas as pd

from common import BT, FROM_MS, OUT, RUNS, TABLES, TEMPLATES, TO_MS, market, summary, trades
from sim import Exit, daily_r, gate, load_series, replay

fam = sys.argv[1]
tpl = TEMPLATES[fam]
t0 = time.time()

bt = sqlite3.connect(f"file:{BT / RUNS[fam] / 'backtest.db'}?mode=ro", uri=True)
sigs = pd.read_sql_query("SELECT symbol, side, bar_close_time FROM signals ORDER BY symbol, bar_close_time", bt)
print(fam, "signals", len(sigs), "symbols", sigs.symbol.nunique())

cache = OUT / f"series_{fam}.pkl"
if cache.exists():
    S = pickle.loads(cache.read_bytes())
else:
    con = market()
    S = {}
    for i, inst in enumerate(sorted(sigs.symbol.unique())):
        S[inst] = load_series(con, inst, tpl["tf"], tpl["atr"])
        if i % 20 == 0:
            print("loaded", i, inst, f"{time.time()-t0:.0f}s", flush=True)
    cache.write_bytes(pickle.dumps(S))
closes = {k: (v.d_ct, v.d_c) for k, v in S.items()}

base = Exit(stop=tpl["stop"], trail=tpl["trail"])
# The variants: few and motivated by the MAE/MFE tables (report section 3), not a search. Bars are the family's tf.
day_bars = 1 if tpl["tf"] == "1d" else 6
VARIANTS = {
    "base": base,
    "stop_wide": Exit(stop=tpl["stop"] + 1.0, trail=tpl["trail"]),
    "stop_tight": Exit(stop=max(1.0, tpl["stop"] - 0.5), trail=tpl["trail"]),
    "trail_wide": Exit(stop=tpl["stop"], trail=tpl["trail"] + 1.0),
    "trail_tight": Exit(stop=tpl["stop"], trail=max(1.0, tpl["trail"] - 1.0)),
    "target_2r": Exit(stop=tpl["stop"], trail=tpl["trail"], target_r=2.0),
    "target_3r": Exit(stop=tpl["stop"], trail=tpl["trail"], target_r=3.0),
    "time_10d": Exit(stop=tpl["stop"], trail=tpl["trail"], max_bars=10 * day_bars),
    "be_1r": Exit(stop=tpl["stop"], trail=tpl["trail"], be_at_r=1.0),
}
if fam == "pattern_4h":
    # the cost lever: a wider stop in R terms makes the fixed bps costs smaller per R
    VARIANTS["stop_3atr_trail_4"] = Exit(stop=3.0, trail=4.0)
    VARIANTS["stop_4atr_trail_6"] = Exit(stop=4.0, trail=6.0)
if fam in ("trend", "dow"):
    VARIANTS["stop_4_trail_4"] = Exit(stop=4.0, trail=4.0)
    VARIANTS["trail_5"] = Exit(stop=tpl["stop"], trail=5.0)
if len(sys.argv) > 2 and sys.argv[2] == "base":
    VARIANTS = {"base": base}

rows, allt = [], []
real = trades(fam)
for name, ex in VARIANTS.items():
    tr = []
    for inst, g in sigs.groupby("symbol"):
        tr += replay(S[inst], g, ex, TO_MS)
    tr = pd.DataFrame(tr)
    tr["variant"] = name
    dr = daily_r(tr, closes, FROM_MS, TO_MS)
    g = gate(tr, dr, n_trials=1)
    g.update(variant=name, family=fam, stop=ex.stop, trail=ex.trail, target_r=ex.target_r, max_bars=ex.max_bars, be_at_r=ex.be_at_r,
             hold_days=((tr.exit_at - tr.opened_at) / 86_400_000).mean(),
             exits=tr.reason.value_counts().to_dict())
    rows.append(g)
    allt.append(tr)
    print(f"{name:20s} n={g['n']:6d} gross={g['sum_gross']:8.1f} net={g['sum_net']:8.1f} mean={g['mean']:+.4f} ci=({g['ci_lo']:+.3f},{g['ci_hi']:+.3f}) "
          f"2x={g['mean_2x']:+.4f} SRa={g['sr_annual']:.3f} dsr1={g['dsr']:.3f} nreq={g['n_req']} {time.time()-t0:.0f}s", flush=True)
    if name == "base":
        s = summary(fam)
        print(f"  runner: n={s['trades']} gross={s['sumGrossR']} net={s['sumNetR']} mean={s['avgNetR']} ci=({s['stats']['ci']['lo']:+.3f},{s['stats']['ci']['hi']:+.3f}) "
              f"SRa={s['stats']['daily']['sharpeAnnual']:.3f} dsr={s['stats']['dsr']['dsr']:.3f}")
        # per-trade match on (instrument, signal_at)
        rk = real.assign(k=real.instrument + "|" + real.signal_at_ms.astype(str)).set_index("k")
        tk = tr.assign(k=tr.instrument + "|" + tr.signal_at.astype(str)).set_index("k")
        both = rk.join(tk[["net_r", "gross_r", "reason"]], rsuffix="_sim", how="inner")
        print(f"  matched {len(both)} of runner {len(rk)} / sim {len(tk)}; |net diff| median {(both.net_r - both.net_r_sim).abs().median():.4f}, "
              f"share within 0.02 R {((both.net_r - both.net_r_sim).abs() < 0.02).mean():.3f}; exit reason agree {(both.exit_reason == both.reason).mean():.3f}")

pd.concat(allt).to_parquet(OUT / f"variants_{fam}.parquet")
res = pd.DataFrame(rows)
res.to_csv(TABLES / f"variants_{fam}.csv", index=False)
print("done", f"{time.time()-t0:.0f}s")
