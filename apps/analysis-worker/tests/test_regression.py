"""Regression fixtures: recomputing every committed step must give the same result hash and frame."""
from __future__ import annotations

import json

import pytest
from conftest import FIXTURES

from analysis_worker.features import VERSION, compute
from analysis_worker.main import versions
from fixturelib import result_sha


@pytest.mark.parametrize("symbol", ["BTCUSDT", "ETHUSDT"])
def test_fixture_steps_reproduce(symbol):
    with open(FIXTURES / "analysis" / f"{symbol}-1h.json") as f:
        fx = json.load(f)
    with open(FIXTURES / fx["barsFile"]) as f:
        bars = json.load(f)["bars"]
    assert fx["version"] == VERSION
    assert fx["versions"] == versions(), "library versions changed: make a new analysis version and new fixtures"
    for st in fx["steps"]:
        res = compute({"instrument": fx["instrument"], "tf": fx["tf"], "version": VERSION,
                       "bars": bars[st["start"]:st["end"]]})
        assert res["frame"] == st["frame"], st["closeTime"]
        assert res["patterns"] == st["patterns"]
        assert result_sha(res) == st["resultSha256"], st["closeTime"]
