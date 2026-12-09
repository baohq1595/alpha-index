"""Shared paths and read-only loaders for the family gate analysis (Dec 2026).

Everything here only reads: market.db is opened with mode=ro (the live paper desk writes to it), the backtest
folders are read as files. Outputs go to data/evaluation/family-gate-2026-12/ (git-ignored, large) and the small
tables the report quotes go to docs/evaluation/family-gate-2026-12/tables/.
"""
from __future__ import annotations

import json
import os
import sqlite3
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path.home() / "workspace" / "alpha-index"
# ALPHA_MARKET_DB points research at a snapshot (data/research/market.db) so the paper desk's file is never opened
MARKET_DB = Path(os.environ.get("ALPHA_MARKET_DB", ROOT / "data" / "market.db"))
BT = ROOT / "data" / "backtests"
OUT = ROOT / "data" / "evaluation" / "family-gate-2026-12"
TABLES = ROOT / "docs" / "evaluation" / "family-gate-2026-12" / "tables"
OUT.mkdir(parents=True, exist_ok=True)
TABLES.mkdir(parents=True, exist_ok=True)

# the latest valid run of each family (folders ending .nolevels / .crashed / .nolevels-stopped are ignored)
RUNS = {
    "trend": "trend_1.0.0_2021-01-01_2026-12-04_2026-12-05T034846",
    "dow": "dow_1.0.0_2021-01-01_2026-12-04_2026-12-05T034846",
    "htf_candle": "htf_candle_1.0.0_2021-01-01_2026-12-04_2026-12-05T034846",
    "pattern_4h": "pattern_4h_1.0.0_2021-01-01_2026-12-04_2026-12-05T120001",
    "confluence": "confluence_1.0.0_2021-01-01_2026-12-04_2026-12-05T101508",
}
# exit templates as frozen in packages/signals/src/families/*.ts
TEMPLATES = {
    "trend": dict(tf="1d", stop=3.0, trail=3.0, atr="atr20"),
    "dow": dict(tf="1d", stop=2.5, trail=3.0, atr="atr20"),
    "htf_candle": dict(tf="1d", stop=2.0, trail=4.0, atr="atr20"),
    "pattern_4h": dict(tf="4h", stop=1.5, trail=2.0, atr="atr14"),
    "confluence": dict(tf="1d", stop=2.0, trail=3.0, atr="atr20"),
}
DAY = 86_400_000
HOUR = 3_600_000
FROM_MS = 1609459200000  # 2021-01-01
TO_MS = 1764892799999 + 365 * DAY  # placeholder, overwritten below
TO_MS = int(pd.Timestamp("2026-12-04T23:59:59.999Z").value // 1_000_000)


def market() -> sqlite3.Connection:
    return sqlite3.connect(f"file:{MARKET_DB}?mode=ro", uri=True)


def summary(fam: str) -> dict:
    return json.loads((BT / RUNS[fam] / "summary.json").read_text())


def trades(fam: str) -> pd.DataFrame:
    df = pd.read_csv(BT / RUNS[fam] / "trades.csv")
    for c in ("signal_at", "opened_at", "closed_at"):
        df[c + "_ms"] = pd.to_datetime(df[c], utc=True).astype("int64") // 1_000_000
    df["family"] = fam
    df["rpu"] = df["risk_amount"] / df["qty"]  # price distance of 1 R, as gross_r uses it
    df["cost_r"] = df["fee_r"] + df["slip_r"] + df["funding_r"]
    df["hold_h"] = (df["closed_at_ms"] - df["opened_at_ms"]) / HOUR
    df["year"] = pd.to_datetime(df["signal_at"], utc=True).dt.year
    return df


def candles(con: sqlite3.Connection, inst: str, tf: str, cols: str = "open_time, close_time, open, high, low, close") -> pd.DataFrame:
    """each bar's latest ingested row (the same rule as MarketRepo.candles)"""
    q = f"""SELECT {cols} FROM candles c JOIN (SELECT open_time ot, max(ingested_at) ia FROM candles
             WHERE instrument_id=? AND tf=? GROUP BY open_time) m ON c.open_time=m.ot AND c.ingested_at=m.ia
            WHERE c.instrument_id=? AND c.tf=? ORDER BY c.open_time"""
    df = pd.read_sql_query(q, con, params=(inst, tf, inst, tf))
    for c in ("open", "high", "low", "close", "quote_volume"):
        if c in df:
            df[c] = df[c].astype(float)
    return df


def frames(con: sqlite3.Connection, inst: str, tf: str, keys: list[str]) -> pd.DataFrame:
    df = pd.read_sql_query(
        "SELECT close_time, values_json, structure FROM ta_frames WHERE instrument_id=? AND tf=? AND version='analysis@1.0.0' ORDER BY close_time",
        con, params=(inst, tf))
    vals = df["values_json"].map(json.loads)
    for k in keys:
        df[k] = vals.map(lambda v: v.get(k)).astype(float)
    return df.drop(columns=["values_json"])


def funding(con: sqlite3.Connection, inst: str) -> pd.DataFrame:
    df = pd.read_sql_query("SELECT funding_time, rate, mark_price FROM funding_rates WHERE instrument_id=? ORDER BY funding_time", con, params=(inst,))
    df["rate"] = df["rate"].astype(float)
    df["mark_price"] = pd.to_numeric(df["mark_price"], errors="coerce")
    return df


def block_ci(day: np.ndarray, r: np.ndarray, resamples: int = 10_000, seed: int = 1) -> tuple[float, float]:
    """95% CI of the pooled mean by bootstrap over calendar-day blocks (as ledger blockBootstrapCi; different RNG)"""
    d = pd.DataFrame({"d": day, "r": r}).groupby("d")["r"].agg(["sum", "count"])
    s, n = d["sum"].to_numpy(), d["count"].to_numpy()
    rng = np.random.default_rng(seed)
    k = len(s)
    idx = rng.integers(0, k, size=(resamples, k))
    means = s[idx].sum(1) / n[idx].sum(1)
    return float(np.percentile(means, 2.5)), float(np.percentile(means, 97.5))
