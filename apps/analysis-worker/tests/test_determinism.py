"""Same window -> byte-identical response, in one process and across processes."""
from __future__ import annotations

import json

from conftest import req
from test_protocol import run

from analysis_worker.main import encode, handle


def test_same_window_same_bytes_in_process(btc):
    line = json.dumps(req(btc, btc["bars"][-1000:]))
    assert encode(handle(line)) == encode(handle(line))


def test_same_window_same_bytes_across_processes(btc):
    line = json.dumps(req(btc, btc["bars"][-1000:]))
    a, _ = run([line])
    b, _ = run([line, line])
    assert a[0] == b[0] == b[1]
