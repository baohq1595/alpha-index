"""Shared helpers for the ta-fixtures scripts and tests (run with the analysis-worker uv project)."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"            # 2-year recordings (not committed; record_bars.py re-creates them exactly)
FIXTURES = ROOT / "fixtures"    # committed
VENUE = "binance-usdm"
SYMBOLS = ["BTCUSDT", "ETHUSDT"]


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    with open(path) as f:
        return [json.loads(line) for line in f if line.strip()]


def load_bars_fixture(symbol: str, tf: str = "1h") -> dict[str, Any]:
    with open(FIXTURES / "bars" / f"{symbol}-{tf}.json") as f:
        return json.load(f)


def request(instrument: str, tf: str, bars: list[dict[str, Any]], rid: int = 0) -> dict[str, Any]:
    return {"id": rid, "op": "compute", "instrument": instrument, "tf": tf, "version": "analysis@1.0.0", "bars": bars}


def result_sha(result: dict[str, Any]) -> str:
    s = json.dumps(result, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(s.encode()).hexdigest()
