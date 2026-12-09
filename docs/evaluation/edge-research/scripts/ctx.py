"""Shared helpers for edge-research checks from E029 on: context fields per signal (for `edge.py context` and
`edge.py attribute`) and the capped-portfolio replica (K 4 per side, 6 entries a day; the E018 research replica).

Context definitions are the ones pre-registered on E025 and reused since:
  breadth200 (fg market_daily), worker atrPctile180 and bbWidthPctile (1d ta_frames), daily swing trend relative to the
  trade (fg script 13 structure: 2-bar pivots usable 2 bars late), retail all-account long/short z (90 d, top-30 coins from
  the Binance metrics archive) relative to the trade, size band (top 10 by trailing 30-day quote volume across the
  universe that day), listing age in days (first `listed` event in market.db `listings`, or an onboard map).
Reads only the snapshot named by ALPHA_MARKET_DB and the fg caches.
"""
from __future__ import annotations

import importlib
import os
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
from common import DAY, MARKET_DB, OUT as FG, TO_MS, candles, frames  # noqa: E402,F401

ytc = importlib.import_module("13_ytc_book")
OUT = ROOT / "data" / "evaluation" / "edge-research"
OUT.mkdir(parents=True, exist_ok=True)


def listing_dates(con) -> dict:
    L = pd.read_sql_query("SELECT instrument_id, min(event_at) t FROM listings WHERE event='listed' GROUP BY instrument_id", con)
    return dict(zip(L.instrument_id, L.t))


def features(S: pd.DataFrame, con, universe: list[str], onboard: dict | None = None) -> pd.DataFrame:
    """S: instrument, bar_close_time, side. universe: every instrument of the cross-section (for the size rank)."""
    F = S[["instrument", "bar_close_time", "side"]].copy().reset_index(drop=True)
    sg = np.where(F.side == "long", 1, -1)
    mk = pd.read_parquet(FG / "market_daily.parquet")
    F["breadth200"] = (F.bar_close_time // DAY).map(mk["breadth200"])
    atrp, bbw, trend, qv = {}, {}, {}, []
    need = set(F.instrument)
    for inst in sorted(set(universe) | need):
        b = candles(con, inst, "1d", "open_time, close_time, open, high, low, close, quote_volume")
        if len(b) < 30:
            continue
        qv.append(pd.DataFrame({"instrument": inst, "day": b.close_time // DAY, "qv30": b.quote_volume.rolling(30).sum()}))
        if inst not in need:
            continue
        fr = frames(con, inst, "1d", ["atrPctile180", "bbWidthPctile"]).set_index("close_time")
        atrp.update({(inst, int(t)): v for t, v in fr.atrPctile180.items()})
        bbw.update({(inst, int(t)): v for t, v in fr.bbWidthPctile.items()})
        st = ytc.structure(SimpleNamespace(h=b.high.to_numpy(), l=b.low.to_numpy(), c=b.close.to_numpy()))[0]
        trend.update({(inst, int(t)): s for t, s in zip(b.close_time, st)})
    key = list(zip(F.instrument, F.bar_close_time))
    F["atr_pctile"] = [atrp.get(k, np.nan) for k in key]
    F["bbw_pctile"] = [bbw.get(k, np.nan) for k in key]
    st = pd.Series([trend.get(k, "none") for k in key], index=F.index)
    F["trend_rel"] = np.where(st == "range", "range",
                              np.where(st.isin(["up", "down"]), np.where((st == "up") == (F.side == "long"), "with", "against"), None))
    D = pd.read_parquet(FG / "oi_daily.parquet")
    z = D.assign(instrument="binance-usdm:" + D.symbol).set_index(["instrument", "close_time"]).gls_z
    zz = pd.Series([z.get(k, np.nan) for k in key], index=F.index) * sg
    F["retail_rel"] = np.where(zz.isna(), None, np.where(zz <= -1, "with_trapped", np.where(zz >= 1, "with_us", "neutral")))
    Q = pd.concat(qv, ignore_index=True).dropna()
    Q["rank"] = Q.groupby("day").qv30.rank(ascending=False, method="first")
    rk = Q.set_index(["instrument", "day"])["rank"]
    r = pd.Series([rk.get((i, int(t // DAY)), np.nan) for i, t in key], index=F.index)
    F["size_band"] = np.where(r.isna(), None, np.where(r <= 10, "top10", "rest"))
    onboard = onboard or listing_dates(con)
    F["age_days"] = [(t - onboard[i]) / DAY if i in onboard else np.nan for i, t in key]
    return F


def daily_closes(con, instruments) -> dict:
    out = {}
    for inst in instruments:
        b = candles(con, inst, "1d", "open_time, close_time, close")
        out[inst] = (b.close_time.to_numpy(), b.close.to_numpy())
    return out


def capped(R: pd.DataFrame, closes: dict, split_ms: int, n_trials: int, seeds: int = 20) -> tuple[dict, dict]:
    """median over tie-break orders of the trades kept by K 4 per side and 6 entries a day; plus the relaxed stats"""
    T = R.assign(setup="x")
    lo, hi = int(T.opened_at.min()), int(min(TO_MS, T.exit_at.max()))
    rows = []
    for sd in range(seeds):
        pt = ytc.portfolio(T, K=4, seed=sd)
        st = ytc.stats(pt, closes, n_trials, lo, hi)
        st["first_half"] = pt[pt.signal_at <= split_ms].net_r.mean()
        st["second_half"] = pt[pt.signal_at > split_ms].net_r.mean()
        rows.append(st)
    med = pd.DataFrame(rows).median(numeric_only=True)
    rel = ytc.stats(T, closes, n_trials, lo, hi)
    return {"rule": "at most 4 open per side, 6 entries a day", "seeds": seeds, "n": int(med.n), "net_r": float(med["mean"]),
            "first_half": float(med.first_half), "second_half": float(med.second_half), "sr_annual": float(med.sr_annual),
            "dsr": float(med.dsr), "n_trials": n_trials}, rel


def filter_round(eid: str, S: pd.DataFrame, F: pd.DataFrame, drop, prev, n_trials: int, why: str, con) -> dict:
    """a pre-registered filter round: base = S without `prev` (the rounds already adopted), kept = base without `drop`,
    dropped = those alone. Pass: dropped net < 0 in both halves and kept > base in both halves. Same split every round."""
    from edgecheck import Exit, check
    ex = Exit(stop=3.0, trail=None, max_bars=7)
    sig = S[["instrument", "bar_close_time", "side"]].reset_index(drop=True)
    split = int(sig.bar_close_time.min() + (sig.bar_close_time.max() - sig.bar_close_time.min()) // 2)
    drop, prev = np.asarray(drop, bool), np.asarray(prev, bool)
    F[~prev].reset_index(drop=True).to_parquet(OUT / f"{eid}_features.parquet")
    sig, drop = sig[~prev], drop[~prev]
    res = {name: check(df, "1d", "atr20", ex, OUT / f"{eid}_{name}.json", split_ms=split)
           for name, df in (("base", sig), ("kept", sig[~drop]), ("dropped", sig[drop]))}
    k, b, d = res["kept"], res["base"], res["dropped"]
    passed = bool(d["first_half"] < 0 and d["second_half"] < 0 and k["first_half"] > b["first_half"] and k["second_half"] > b["second_half"])
    R = pd.read_parquet(OUT / f"{eid}_kept.trades.parquet")
    cap, rel = capped(R, daily_closes(con, R.instrument.unique()), split, n_trials)
    k.update({"base_net_r": b["net_r"], "base_first_half": b["first_half"], "base_second_half": b["second_half"],
              "dropped_n": d["n"], "dropped_net_r": d["net_r"], "dropped_first_half": d["first_half"],
              "dropped_second_half": d["second_half"], "dropped_t": d["t"], "filter": why, "advance": passed,
              "advance_rule": "pre-registered: dropped net < 0 in both halves and kept net > base net in both halves",
              "capped": cap, "relaxed_sr_annual": float(rel["sr_annual"]), "relaxed_dsr": float(rel["dsr"])})
    import json
    (OUT / f"{eid}.json").write_text(json.dumps(k, indent=1, default=float))
    (OUT / f"{eid}.trades.parquet").write_bytes((OUT / f"{eid}_kept.trades.parquet").read_bytes())
    for name, x in res.items():
        print(f"{name:8} n {x['n']:4}  net {x['net_r']:+.3f} (t {x['t']:+.2f})  halves {x['first_half']:+.3f} / {x['second_half']:+.3f}  "
              f"edge vs placebo {x['edge_vs_placebo']:+.3f} ({x['edge_first_half']:+.3f} / {x['edge_second_half']:+.3f})")
    print("pass:", passed, "| capped:", {kk: (round(v, 3) if isinstance(v, float) else v) for kk, v in cap.items()})
    return k
