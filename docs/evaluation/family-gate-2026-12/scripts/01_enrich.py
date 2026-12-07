"""Per-trade enrichment: MAE/MFE from the 1h path, market regime, liquidity rank and listing age at the signal.

Output: data/evaluation/family-gate-2026-12/trades_enriched.parquet (one row per trade of the five runs), plus
market_daily.parquet (the perp_core equal-weight index, breadth and vol regime used as the market proxy).

Why a market proxy and not BTC: market.db has BTCUSDT (and ETHUSDT) bars only from 2025-07-22 and perp_core
membership from 2025-08-11 (see report finding F0), so BTC cannot label 2021-2025 regimes.
"""
from __future__ import annotations

import json
import time

import numpy as np
import pandas as pd

from common import DAY, HOUR, OUT, RUNS, candles, market, trades

t0 = time.time()
con = market()

# ---------- trades of the five runs
T = pd.concat([trades(f) for f in RUNS], ignore_index=True)
print("trades", len(T), {f: int((T.family == f).sum()) for f in RUNS})

# ---------- perp_core membership, onboard dates
mem = pd.read_sql_query("SELECT instrument_id, valid_from, valid_to FROM universe_members WHERE universe='perp_core@binance-usdm'", con)
mem["valid_to"] = mem["valid_to"].fillna(np.iinfo(np.int64).max).astype("int64")
first_in = mem.groupby("instrument_id")["valid_from"].min()
onboard = pd.read_sql_query("SELECT id instrument_id, onboard_at FROM instruments WHERE venue='binance-usdm'", con).set_index("instrument_id")["onboard_at"]

# ---------- daily candles + frames of every instrument that was ever a member (for breadth, liquidity rank, index)
insts = sorted(mem.instrument_id.unique())
q = """SELECT c.instrument_id, c.close_time, c.close, c.quote_volume FROM candles c
       JOIN (SELECT instrument_id i, open_time ot, max(ingested_at) ia FROM candles WHERE tf='1d' GROUP BY instrument_id, open_time) m
         ON c.instrument_id=m.i AND c.open_time=m.ot AND c.ingested_at=m.ia
       WHERE c.tf='1d'"""
D1 = pd.read_sql_query(q, con)
D1 = D1[D1.instrument_id.isin(insts)].copy()
D1["close"] = D1["close"].astype(float)
D1["quote_volume"] = D1["quote_volume"].astype(float)
D1["day"] = D1["close_time"] // DAY
print("daily candles", len(D1), f"{time.time()-t0:.0f}s")

F1 = pd.read_sql_query("SELECT instrument_id, close_time, values_json, structure FROM ta_frames WHERE tf='1d' AND version='analysis@1.0.0'", con)
F1 = F1[F1.instrument_id.isin(insts)].copy()
v = F1["values_json"].map(json.loads)
for k in ("ema200DistAtr", "ema50DistAtr", "ema50SlopePct", "adx14", "atrPct", "atrPctile180", "rsi14"):
    F1[k] = v.map(lambda d, k=k: d.get(k)).astype(float)
F1 = F1.drop(columns=["values_json"])
F1["day"] = F1["close_time"] // DAY
print("daily frames", len(F1), f"{time.time()-t0:.0f}s")

# membership per (instrument, day)
days = np.arange(D1.day.min(), D1.day.max() + 1)
rows = []
for r in mem.itertuples():
    d0 = r.valid_from // DAY
    d1 = min(r.valid_to // DAY, days[-1] + 1)
    for d in range(d0, d1):
        rows.append((r.instrument_id, d))
M = pd.DataFrame(rows, columns=["instrument_id", "day"]).drop_duplicates()
M["member"] = True

# liquidity: 30-day median quote volume, ranked among that day's members
D1 = D1.sort_values(["instrument_id", "day"])
D1["qv30"] = D1.groupby("instrument_id")["quote_volume"].transform(lambda s: s.rolling(30, min_periods=20).median())
D1["ret"] = D1.groupby("instrument_id")["close"].transform(lambda s: np.log(s).diff())
DM = D1.merge(M, on=["instrument_id", "day"], how="inner")
DM["liq_rank"] = DM.groupby("day")["qv30"].rank(ascending=False, method="first")

# market proxy: equal-weight mean log return of the day's members; breadth = share of members above their EMA 200
FM = F1.merge(M, on=["instrument_id", "day"], how="inner")
breadth = FM.groupby("day").apply(lambda g: (g.ema200DistAtr > 0).mean() if g.ema200DistAtr.notna().sum() >= 10 else np.nan)
idx = DM.groupby("day")["ret"].mean().rename("mkt_ret").to_frame()
idx["breadth200"] = breadth
idx["mkt_cum"] = idx["mkt_ret"].fillna(0).cumsum()
idx["mkt_ret50"] = idx["mkt_cum"] - idx["mkt_cum"].shift(50)
idx["mkt_vol30"] = idx["mkt_ret"].rolling(30).std() * np.sqrt(365)
idx["mkt_vol_pctile"] = idx["mkt_vol30"].rolling(365, min_periods=120).rank(pct=True)
idx.to_parquet(OUT / "market_daily.parquet")

# ---------- context at the signal: the last daily close at or before the signal
T["sig_day"] = np.where(T["signal_at_ms"] % DAY == DAY - 1, T["signal_at_ms"] // DAY, T["signal_at_ms"] // DAY - 1)
T = T.merge(F1[["instrument_id", "day", "ema200DistAtr", "ema50SlopePct", "adx14", "atrPct", "atrPctile180", "rsi14", "structure"]]
            .rename(columns={"instrument_id": "instrument", "day": "sig_day"}), on=["instrument", "sig_day"], how="left")
T = T.merge(DM[["instrument_id", "day", "liq_rank", "qv30"]].rename(columns={"instrument_id": "instrument", "day": "sig_day"}),
            on=["instrument", "sig_day"], how="left")
T = T.merge(idx[["breadth200", "mkt_ret50", "mkt_vol_pctile"]], left_on="sig_day", right_index=True, how="left")
T["tenure_d"] = (T["signal_at_ms"] - T["instrument"].map(first_in)) / DAY
T["listing_age_d"] = (T["signal_at_ms"] - T["instrument"].map(onboard)) / DAY

# ---------- MAE / MFE in R from the 1h path between entry and exit
sg = np.where(T.side == "long", 1.0, -1.0)
T["mfe_r"] = np.nan
T["mae_r"] = np.nan
T["mfe_at_h"] = np.nan
for k, (inst, g) in enumerate(T.groupby("instrument")):
    h = candles(con, inst, "1h", "c.open_time, c.high, c.low, c.close")
    ot = h.open_time.to_numpy()
    hi = h.high.to_numpy()
    lo = h.low.to_numpy()
    for i, r in g.iterrows():
        a = np.searchsorted(ot, r.opened_at_ms, "left")
        b = np.searchsorted(ot, r.closed_at_ms, "left")  # bars opening before the exit time
        s = 1.0 if r.side == "long" else -1.0
        fav = (hi[a:b] - r.entry) if s > 0 else (r.entry - lo[a:b])
        adv = (r.entry - lo[a:b]) if s > 0 else (hi[a:b] - r.entry)
        ex = s * (r.exit - r.entry)
        mfe = max(fav.max() if len(fav) else -np.inf, ex)
        mae = max(adv.max() if len(adv) else -np.inf, -ex)
        T.at[i, "mfe_r"] = mfe / r.rpu
        T.at[i, "mae_r"] = mae / r.rpu
        T.at[i, "mfe_at_h"] = (ot[a + int(np.argmax(fav))] - r.opened_at_ms) / HOUR if len(fav) else 0.0
    if k % 25 == 0:
        print(k, inst, f"{time.time()-t0:.0f}s", flush=True)

T["giveback_r"] = T["mfe_r"] - T["gross_r"]
T.to_parquet(OUT / "trades_enriched.parquet")
print("done", len(T), f"{time.time()-t0:.0f}s")
print(T.groupby("family")[["mfe_r", "mae_r", "liq_rank", "breadth200", "atrPctile180"]].describe().T.to_string())
