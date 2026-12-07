"""Download Binance USD-M daily `metrics` archives (5-min open interest, top-trader and global long/short ratios, taker
buy/sell volume ratio) for the frozen top-30-by-market-cap list (owner decision 7 Dec 2026), 2021-01-01..2026-12-04.
Source: https://data.binance.vision/data/futures/um/daily/metrics/<SYM>/<SYM>-metrics-<YYYY-MM-DD>.zip (public).
Resumable: a zip already on disk, or a `.missing` marker for a 404, is skipped. Raw zips go to data/raw/binance_metrics
(git-ignored); nothing is written to market.db. Then `parse` builds data/evaluation/family-gate-2026-12/oi_1h.parquet
(last 5-min sample of each hour per symbol).
Usage: python 15_oi_download.py download | parse
"""
import io
import sys
import urllib.error
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor

import pandas as pd

from common import OUT, ROOT, TABLES

RAW = ROOT / "data" / "raw" / "binance_metrics"
URL = "https://data.binance.vision/data/futures/um/daily/metrics/{s}/{s}-metrics-{d}.zip"
top = pd.read_csv(TABLES / "backtest_universe_top30_mcap_2026-12-07.csv")
SYMS = list(top.binance_usdm_symbol)
DAYS = pd.date_range("2021-01-01", "2026-12-04", freq="D").strftime("%Y-%m-%d")


def get(job):
    s, d = job
    p = RAW / s / f"{s}-metrics-{d}.zip"
    m = p.with_suffix(".missing")
    if p.exists() or m.exists():
        return "skip"
    p.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(3):
        try:
            with urllib.request.urlopen(URL.format(s=s, d=d), timeout=30) as r:
                b = r.read()
            p.write_bytes(b)
            return "ok"
        except urllib.error.HTTPError as e:
            if e.code == 404:
                m.touch()
                return "404"
        except Exception:
            pass
    return "fail"


def download():
    jobs = [(s, d) for s in SYMS for d in DAYS]
    n = {"ok": 0, "404": 0, "skip": 0, "fail": 0}
    with ThreadPoolExecutor(16) as ex:
        for i, r in enumerate(ex.map(get, jobs)):
            n[r] += 1
            if i % 2000 == 0:
                print(i, len(jobs), n, flush=True)
    print("done", n, flush=True)


def parse():
    out = []
    for s in SYMS:
        frames = []
        for p in sorted((RAW / s).glob("*.zip")):
            try:
                with zipfile.ZipFile(p) as z:
                    name = z.namelist()[0]
                    df = pd.read_csv(io.BytesIO(z.read(name)))
            except Exception as e:
                print("bad", p.name, e)
                continue
            frames.append(df)
        if not frames:
            continue
        df = pd.concat(frames, ignore_index=True)
        df["ts"] = pd.to_datetime(df.create_time, utc=True)
        df = df.sort_values("ts").drop_duplicates("ts")
        df["hour"] = df.ts.dt.floor("h")
        h = df.groupby("hour").last().reset_index()
        h = h.rename(columns={"sum_open_interest": "oi", "sum_open_interest_value": "oi_usd",
                              "count_toptrader_long_short_ratio": "top_ls_accounts", "sum_toptrader_long_short_ratio": "top_ls_positions",
                              "count_long_short_ratio": "global_ls", "sum_taker_long_short_vol_ratio": "taker_ratio"})
        h["symbol"] = s
        out.append(h[["symbol", "hour", "ts", "oi", "oi_usd", "top_ls_accounts", "top_ls_positions", "global_ls", "taker_ratio"]])
        print(s, len(h), h.hour.min(), h.hour.max(), flush=True)
    pd.concat(out, ignore_index=True).to_parquet(OUT / "oi_1h.parquet")


if __name__ == "__main__":
    {"download": download, "parse": parse}[sys.argv[1]]()
