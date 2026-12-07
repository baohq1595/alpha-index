"""Backfill market.db `long_short_ratio` (migration 0006, retail_ls@1.0.0) from the Binance metrics archive.

Owner OK 7 Dec 2026 to write this table in the live market.db. Only this table is written (INSERT OR IGNORE, so a
rerun adds nothing); the live deriv-sync job keeps it current from the API, which holds only the last 30 days.
  download: for perp_core members (current, read from market.db), fetch the last 150 days of daily metrics zips that
            are not on disk yet (enough for the 90-day z-score), same source and layout as 15_oi_download.py.
  load:     every coin with zips on disk that is a known instrument: one sample per hour (the hour's last 5-min
            `count_long_short_ratio`, the definition 18_oi.py used), from the first zip to the last.
  check:    before load: archive vs live API rows on the hours both cover (the server must have synced once).
Usage: python 20_backfill_long_short.py download | load | check
"""
import importlib
import io
import sqlite3
import sys
import zipfile
from concurrent.futures import ThreadPoolExecutor

import pandas as pd

from common import ROOT

DL = importlib.import_module("15_oi_download")
RAW = DL.RAW
DB = ROOT / "data" / "market.db"
VENUE = "binance-usdm"


def core_members(con):
    q = "SELECT instrument_id FROM universe_members WHERE universe='perp_core@binance-usdm' AND valid_to IS NULL"
    return sorted(r[0].split(":", 1)[1] for r in con.execute(q))


def download():
    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    missing = core_members(con)  # zips already on disk are skipped
    days = pd.date_range(end=pd.Timestamp.utcnow().normalize() - pd.Timedelta(days=1), periods=150, freq="D").strftime("%Y-%m-%d")
    jobs = [(s, d) for s in missing for d in days]
    print("symbols:", missing, "files:", len(jobs), flush=True)
    n = {"ok": 0, "404": 0, "skip": 0, "fail": 0}
    with ThreadPoolExecutor(16) as ex:
        for r in ex.map(DL.get, jobs):
            n[r] += 1
    print("done", n, flush=True)


def hourly(sym):
    frames = []
    for p in sorted((RAW / sym).glob("*.zip")):
        try:
            with zipfile.ZipFile(p) as z:
                frames.append(pd.read_csv(io.BytesIO(z.read(z.namelist()[0])), usecols=["create_time", "count_long_short_ratio"]))
        except Exception as e:  # a corrupt zip is skipped, as in 15_oi_download.parse
            print("bad", p.name, e)
    if not frames:
        return None
    df = pd.concat(frames, ignore_index=True)
    df["ts"] = pd.to_datetime(df.create_time, utc=True).astype("int64") // 1_000_000
    df = df.dropna(subset=["count_long_short_ratio"])
    df = df[df.count_long_short_ratio > 0].sort_values("ts").drop_duplicates("ts")
    df["hour"] = df.ts // 3_600_000
    return df.groupby("hour").last().reset_index()[["ts", "count_long_short_ratio"]]


def load():
    con = sqlite3.connect(DB, timeout=60)
    con.execute("PRAGMA busy_timeout=60000")
    known = {r[0] for r in con.execute("SELECT id FROM instruments")}
    total = 0
    for d in sorted(RAW.iterdir()):
        inst = f"{VENUE}:{d.name}"
        if not d.is_dir() or inst not in known:
            continue
        h = hourly(d.name)
        if h is None:
            continue
        rows = [(inst, int(t), float(v)) for t, v in zip(h.ts, h.count_long_short_ratio)]
        with con:
            cur = con.executemany("INSERT OR IGNORE INTO long_short_ratio (instrument_id, ts, ratio) VALUES (?,?,?)", rows)
        total += cur.rowcount
        print(d.name, len(rows), "rows", pd.to_datetime(h.ts.min(), unit="ms").date(), "..", pd.to_datetime(h.ts.max(), unit="ms").date(),
              "inserted", cur.rowcount, flush=True)
    print("inserted", total)


def check():
    """Run before `load`: then every stored row came from the live API, so the overlap compares the two sources."""
    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    out = []
    for sym in ("BTCUSDT", "ETHUSDT", "SOLUSDT", "DOGEUSDT"):
        a = hourly(sym).set_index("ts").count_long_short_ratio
        live = pd.read_sql_query("SELECT ts, ratio FROM long_short_ratio WHERE instrument_id=?", con,
                                 params=(f"{VENUE}:{sym}",)).set_index("ts").ratio
        both = a.index.intersection(live.index)
        diff = (a.loc[both] - live.loc[both]).abs()
        out.append({"symbol": sym, "api_rows": len(live), "overlap_hours": len(both),
                    "max_abs_diff": diff.max() if len(both) else None, "median_abs_diff": diff.median() if len(both) else None})
    print(pd.DataFrame(out).to_string())


if __name__ == "__main__":
    {"download": download, "load": load, "check": check}[sys.argv[1]]()
