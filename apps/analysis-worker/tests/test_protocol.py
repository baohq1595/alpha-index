"""Worker contract: valid JSON lines only, ids echoed, errors as {ok:false}, short and empty windows."""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

from conftest import req


def worker_cmd() -> list[str]:
    exe = Path(sys.executable).parent / "worker"
    return [str(exe)] if exe.exists() else [shutil.which("worker") or "worker"]


def run(lines: list[str]) -> tuple[list[str], str]:
    p = subprocess.run(worker_cmd(), input="\n".join(lines) + "\n", capture_output=True, text=True, timeout=60)
    assert p.returncode == 0, p.stderr
    return p.stdout.splitlines(), p.stderr


def test_every_stdout_line_is_one_json_response(btc):
    bars = btc["bars"]
    msgs = [
        json.dumps({"id": "a", "op": "ping"}),
        json.dumps({"id": 2, "op": "versions"}),
        json.dumps(req(btc, bars[-1000:], 3)),
        json.dumps(req(btc, bars[:5], 4)),
        json.dumps(req(btc, [], 5)),
        "{not json",
        json.dumps({"id": 7, "op": "nope"}),
        json.dumps({**req(btc, bars[-10:], 8), "version": "analysis@0.0.1"}),
        json.dumps(req(btc, bars[-1001:], 9)),
        "",
    ]
    out, _err = run(msgs)
    assert len(out) == 9  # the blank line gets no answer
    parsed = [json.loads(line) for line in out]
    assert [m["id"] for m in parsed] == ["a", 2, 3, 4, 5, None, 7, 8, 9]
    ok = {m["id"]: m["ok"] for m in parsed}
    assert ok == {"a": True, 2: True, 3: True, 4: True, 5: False, None: False, 7: False, 8: False, 9: False}
    v = parsed[1]["result"]["versions"]
    assert v["TA-Lib"] == "0.8.3" and v["ta-lib-python"] == "0.8.3.post1"
    assert v["smartmoneyconcepts"] == "0.0.27" and v["marketprofile"] == "0.2.0"
    full, short = parsed[2]["result"], parsed[3]["result"]
    assert full["frame"]["warm"] is True and short["frame"]["warm"] is False
    assert all(x is None for k, x in short["frame"]["values"].items() if k == "ema200")
    assert "Thank you" not in "".join(out)


def test_timing_rule_on_a_full_window(btc):
    from analysis_worker.features import compute

    bars = btc["bars"][-1000:]
    r = compute(req(btc, bars))
    last = bars[-1]["closeTime"]
    half_start = bars[500]["closeTime"]
    assert r["frame"]["closeTime"] == last
    assert r["events"], "a 1,000-bar window has structure events"
    for e in r["events"]:
        assert e["finalAt"] == last
        assert half_start <= e["drawnAt"] < last
        assert e["id"].startswith("E") and len(e["id"]) == 13
        assert e["kind"] not in ("sweep_high", "sweep_low"), "S15: sweeps are left out of analysis@1.0.0"


def test_prices_are_input_decimal_strings(btc):
    from analysis_worker.features import compute

    bars = btc["bars"][-1000:]
    highs = {b["high"] for b in bars}
    lows = {b["low"] for b in bars}
    r = compute(req(btc, bars))
    for e in r["events"]:
        if e["kind"] in ("swing_high", "bos_up", "choch_up"):
            assert e["price"] in highs, e
        if e["kind"] in ("swing_low", "bos_down", "choch_down"):
            assert e["price"] in lows, e
    v = r["frame"]["values"]
    assert v["pdh"] in {float(h) for h in highs} and v["pdl"] in {float(x) for x in lows}
