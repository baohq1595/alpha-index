"""Every indicator matches pandas-ta-classic (talib=False) after warm-up, within its tolerance."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from crosscheck import TOLERANCE, compare, reference  # noqa: E402
from fixturelib import FIXTURES, SYMBOLS, load_bars_fixture  # noqa: E402

from analysis_worker.features import INDICATOR_KEYS  # noqa: E402


def test_every_indicator_has_a_tolerance():
    assert sorted(TOLERANCE) == sorted(INDICATOR_KEYS)


@pytest.mark.parametrize("symbol", SYMBOLS)
def test_crosscheck_after_warmup(symbol):
    with open(FIXTURES / "analysis" / f"{symbol}-1h.json") as f:
        fx = json.load(f)
    bars = load_bars_fixture(symbol)["bars"]
    full = [s for s in fx["steps"] if s["kind"] == "full"]
    for st in full[::10] + [full[-1]]:
        bad = compare(st["frame"]["values"], reference(bars[st["start"]:st["end"]]))
        assert not bad, (st["closeTime"], bad)
