from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[3]
FIXTURES = REPO / "tools" / "ta-fixtures" / "fixtures"
sys.path.insert(0, str(REPO / "tools" / "ta-fixtures"))


@pytest.fixture(scope="session")
def btc() -> dict:
    with open(FIXTURES / "bars" / "BTCUSDT-1h.json") as f:
        return json.load(f)


def req(fx: dict, bars: list, rid: int = 1) -> dict:
    return {"id": rid, "op": "compute", "instrument": fx["instrument"], "tf": fx["tf"], "version": "analysis@1.0.0",
            "bars": bars}
