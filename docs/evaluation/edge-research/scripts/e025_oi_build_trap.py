"""E025 research check: fade the crowd that opened positions in a 3-day open-interest build once price closes back
beyond where the build started (pre-registered in knowledge/price-action/wiki/exp-025-oi-build-trap.md before this
script ran).

Signals (1d, top-30 coins with the Binance metrics archive):
  build bar b: log(OI_b / OI_b-3) >= log(1.05); short build if close_b < close_b-3 (we go long), long build if above;
  trap sprung: first close q in b+1..b+3 back beyond close_b-3; one signal per (coin, q, side); both sides on the same
  coin and bar -> both skipped.
Trades: edgecheck (runner replica): next open at market, 3 ATR(20) stop, exit at the 7th daily close, one position per
coin, costs and funding. Every signal traded (relaxed); then the same trades under the portfolio limits (K 4 per side,
6 entries a day, median of 20 tie-break orders: the E018 research replica) with DSR at this line's N.
Context fields per signal are written to E025_features.parquet for `edge.py context` and `edge.py attribute`.

Reads the market.db snapshot only (ALPHA_MARKET_DB, default data/research/market.db) plus the fg caches:
oi_daily.parquet (fg 18), funding_features.parquet (fg 16), market_daily.parquet (fg 01).
Run:  ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e025_oi_build_trap.py
Rounds: EID=E026 LEVEL=extreme N_TRIALS=27 (level at the build's extreme), see each experiment page for its env.
"""
from __future__ import annotations

import importlib
import json
import os
import sqlite3
import sys
from pathlib import Path
from types import SimpleNamespace

ROOT = Path.home() / "workspace" / "alpha-index"
os.environ.setdefault("ALPHA_MARKET_DB", str(ROOT / "data" / "research" / "market.db"))
assert "research" in os.environ["ALPHA_MARKET_DB"], "research reads the snapshot, never data/market.db"

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

sys.path.insert(0, str(ROOT / "knowledge" / "price-action" / "tools"))
sys.path.insert(0, str(ROOT / "docs" / "evaluation" / "family-gate-2026-12" / "scripts"))
from common import DAY, MARKET_DB, OUT as FG, TABLES, TO_MS, candles, frames  # noqa: E402
from edgecheck import Exit, check  # noqa: E402

ytc = importlib.import_module("13_ytc_book")  # structure() for the swing trend, portfolio() and stats() for the caps

EID = os.environ.get("EID", "E025")
OUT = ROOT / "data" / "evaluation" / "edge-research"
OUT.mkdir(parents=True, exist_ok=True)
EXIT = Exit(stop=3.0, trail=None, max_bars=7)
OI_CUT = np.log(1.05)
WINDOW = 3          # build window and reclaim window (bars)
N_TRIALS = int(os.environ.get("N_TRIALS", 22))  # the oi_trap line's trials so far (DSR N)
LEVEL = os.environ.get("LEVEL", "start")  # start: close_b-3 (E025); extreme: the build bars' extreme (E026)
SEEDS = 20


def build_signals(D: pd.DataFrame) -> pd.DataFrame:
    ev = []
    for sym, g in D.sort_values("close_time").groupby("symbol"):
        g = g.reset_index(drop=True)
        c, oc, ct = g.close.to_numpy(), g.oi_chg3.to_numpy(), g.close_time.to_numpy()
        hi, lo = g.high.to_numpy(), g.low.to_numpy()
        for b in range(WINDOW, len(g)):
            if not np.isfinite(oc[b]) or oc[b] < OI_CUT:
                continue
            start = c[b - WINDOW]
            if c[b] < start:
                side, sg = "long", 1.0
            elif c[b] > start:
                side, sg = "short", -1.0
            else:
                continue
            if LEVEL == "extreme":  # beyond every price traded in the build bars b-2..b
                lvl = hi[b - WINDOW + 1:b + 1].max() if sg > 0 else lo[b - WINDOW + 1:b + 1].min()
            else:
                lvl = start
            for q in range(b + 1, min(b + WINDOW, len(g) - 1) + 1):
                if sg * (c[q] - lvl) > 0:
                    ev.append({"instrument": f"binance-usdm:{sym}", "bar_close_time": int(ct[q]), "side": side,
                               "build_bar": int(ct[b]), "level": float(lvl), "oi_chg3": float(oc[b])})
                    break
    S = pd.DataFrame(ev).sort_values(["instrument", "bar_close_time", "build_bar"])
    S = S.drop_duplicates(["instrument", "bar_close_time", "side"], keep="last")
    both = S.groupby(["instrument", "bar_close_time"]).side.transform("nunique") > 1
    return S[~both].reset_index(drop=True)


def features(S: pd.DataFrame, D: pd.DataFrame, con) -> pd.DataFrame:
    F = S[["instrument", "bar_close_time", "side"]].copy()
    sg = np.where(F.side == "long", 1, -1)
    mk = pd.read_parquet(FG / "market_daily.parquet")
    F["breadth200"] = (F.bar_close_time // DAY).map(mk["breadth200"])
    # worker frames and the swing trend, per coin
    atrp, bbw, trend, qv = {}, {}, {}, []
    for inst in sorted(set(D.symbol.map(lambda s: f"binance-usdm:{s}"))):
        fr = frames(con, inst, "1d", ["atrPctile180", "bbWidthPctile"]).set_index("close_time")
        atrp.update({(inst, int(t)): v for t, v in fr.atrPctile180.items()})
        bbw.update({(inst, int(t)): v for t, v in fr.bbWidthPctile.items()})
        b = candles(con, inst, "1d", "open_time, close_time, open, high, low, close, quote_volume")
        if len(b) < 30:
            continue
        st = ytc.structure(SimpleNamespace(h=b.high.to_numpy(), l=b.low.to_numpy(), c=b.close.to_numpy()))[0]
        trend.update({(inst, int(t)): s for t, s in zip(b.close_time, st)})
        qv.append(pd.DataFrame({"instrument": inst, "day": b.close_time // DAY, "qv30": b.quote_volume.rolling(30).sum()}))
    key = list(zip(F.instrument, F.bar_close_time))
    F["atr_pctile"] = [atrp.get(k, np.nan) for k in key]
    F["bbw_pctile"] = [bbw.get(k, np.nan) for k in key]
    st = pd.Series([trend.get(k, "none") for k in key], index=F.index)
    F["trend_rel"] = np.where(st == "range", "range",
                              np.where(st.isin(["up", "down"]), np.where((st == "up") == (F.side == "long"), "with", "against"), None))
    fu = pd.read_parquet(FG / "funding_features.parquet").set_index(["instrument", "t"]).pct
    pct = pd.Series([fu.get(k, np.nan) for k in key], index=F.index)
    trapped_pays = ((F.side == "long") & (pct <= 1 / 3)) | ((F.side == "short") & (pct > 2 / 3))
    F["funding_trapped"] = np.where(pct.isna(), None, np.where(trapped_pays, "yes", "no"))
    z = D.assign(instrument="binance-usdm:" + D.symbol).set_index(["instrument", "close_time"]).gls_z
    zz = pd.Series([z.get(k, np.nan) for k in key], index=F.index) * sg  # <= -1: retail with the trapped side
    F["retail_rel"] = np.where(zz.isna(), None, np.where(zz <= -1, "with_trapped", np.where(zz >= 1, "with_us", "neutral")))
    Q = pd.concat(qv, ignore_index=True).dropna()
    Q["rank"] = Q.groupby("day").qv30.rank(ascending=False, method="first")
    rk = Q.set_index(["instrument", "day"])["rank"]
    r = pd.Series([rk.get((i, int(t // DAY)), np.nan) for i, t in key], index=F.index)
    F["size_band"] = np.where(r.isna(), None, np.where(r <= 10, "top10", "rest"))
    top = pd.read_csv(TABLES / "backtest_universe_top30_mcap_2026-12-07.csv")
    onboard = {f"binance-usdm:{s}": pd.Timestamp(d, tz="UTC").value // 1_000_000 for s, d in zip(top.binance_usdm_symbol, top.perp_onboard)}
    F["age_days"] = [(t - onboard[i]) / DAY if i in onboard else np.nan for i, t in key]
    F["oi_chg3"] = S.oi_chg3.to_numpy()
    return F


def capped(R: pd.DataFrame, closes: dict, split_ms: int) -> dict:
    T = R.assign(setup="oi_trap")
    lo, hi = int(T.opened_at.min()), int(min(TO_MS, T.exit_at.max()))
    rows = []
    for sd in range(SEEDS):
        pt = ytc.portfolio(T, K=4, seed=sd)
        st = ytc.stats(pt, closes, N_TRIALS, lo, hi)
        st["first_half"] = pt[pt.signal_at <= split_ms].net_r.mean()
        st["second_half"] = pt[pt.signal_at > split_ms].net_r.mean()
        rows.append(st)
    med = pd.DataFrame(rows).median(numeric_only=True)
    rel = ytc.stats(T, closes, N_TRIALS, lo, hi)
    return {"rule": "at most 4 open per side, 6 entries a day", "seeds": SEEDS, "n": int(med.n), "net_r": float(med["mean"]),
            "first_half": float(med.first_half), "second_half": float(med.second_half), "sr_annual": float(med.sr_annual),
            "dsr": float(med.dsr), "n_trials": N_TRIALS}, rel


def main():
    D = pd.read_parquet(FG / "oi_daily.parquet")
    S = build_signals(D)
    print(f"{len(S)} signals ({S.side.value_counts().to_dict()}), {S.instrument.nunique()} coins, "
          f"{pd.Timestamp(S.bar_close_time.min(), unit='ms').date()} to {pd.Timestamp(S.bar_close_time.max(), unit='ms').date()}", flush=True)
    con = sqlite3.connect(f"file:{MARKET_DB}?mode=ro", uri=True)
    F = features(S, D, con)
    F.to_parquet(OUT / f"{EID}_features.parquet")
    res = check(S[["instrument", "bar_close_time", "side"]], "1d", "atr20", EXIT, OUT / f"{EID}.json")
    R = pd.read_parquet(OUT / f"{EID}.trades.parquet")
    closes = {}
    for inst in R.instrument.unique():
        b = candles(con, inst, "1d", "open_time, close_time, close")
        closes[inst] = (b.close_time.to_numpy(), b.close.to_numpy())
    cap, rel = capped(R, closes, res["split_ms"])
    res.update({"capped": cap, "relaxed_sr_annual": float(rel["sr_annual"]), "relaxed_dsr": float(rel["dsr"]),
                "universe": "top-30 by mcap (7 Dec 2026) with the Binance metrics OI archive", "market_db": str(MARKET_DB)})
    (OUT / f"{EID}.json").write_text(json.dumps(res, indent=1, default=float))
    print(json.dumps({k: v for k, v in res.items() if k not in ("by_year",)}, indent=1, default=float))


if __name__ == "__main__":
    main()
