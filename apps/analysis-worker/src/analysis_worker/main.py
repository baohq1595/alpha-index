"""JSON-lines protocol over stdin/stdout.

Request  {"id", "op": "compute"|"attention"|"versions"|"ping", "instrument", "tf", "version", "bars": [...]}
Response {"id", "ok": true, "result": ...} or {"id", "ok": false, "error": "..."}

One line per message. Nothing else is ever written to stdout: the real stdout is kept for the protocol and
sys.stdout is pointed at stderr, so a library print cannot corrupt the stream. No network, DB or file access.
"""
from __future__ import annotations

import json
import sys
from importlib import metadata
from typing import Any, TextIO

from .attention import SPEC as ATTENTION_SPEC
from .attention import VERSION as ATTENTION_VERSION
from .attention import compute_attention
from .features import SPEC, VERSION, RequestError, compute
from .libs import talib


def versions() -> dict[str, str]:
    def v(dist: str) -> str:
        try:
            return metadata.version(dist)
        except metadata.PackageNotFoundError:
            return "unknown"

    c_core = getattr(talib, "__ta_version__", b"")
    c_core = c_core.decode() if isinstance(c_core, bytes) else str(c_core)
    return {
        "analysis": VERSION,
        "analysis-worker": v("analysis-worker"),
        "python": ".".join(map(str, sys.version_info[:3])),
        "TA-Lib": c_core.split(" ")[0] or "unknown",
        "ta-lib-python": v("TA-Lib"),
        "smartmoneyconcepts": v("smartmoneyconcepts"),
        "marketprofile": v("marketprofile"),
        "numpy": v("numpy"),
        "pandas": v("pandas"),
        "scipy": v("scipy"),
    }


def encode(msg: dict[str, Any]) -> str:
    return json.dumps(msg, sort_keys=True, separators=(",", ":"), allow_nan=False, ensure_ascii=True)


def handle(line: str) -> dict[str, Any]:
    try:
        msg = json.loads(line)
    except json.JSONDecodeError as e:
        return {"id": None, "ok": False, "error": f"bad json: {e.msg}"}
    if not isinstance(msg, dict):
        return {"id": None, "ok": False, "error": "a request must be a JSON object"}
    rid = msg.get("id")
    op = msg.get("op")
    try:
        if op == "ping":
            result: Any = {"pong": True, "version": VERSION}
        elif op == "versions":
            result = {"versions": versions(), "spec": SPEC, "radar": {"version": ATTENTION_VERSION, "spec": ATTENTION_SPEC}}
        elif op == "compute":
            result = compute(msg)
        elif op == "attention":
            result = compute_attention(msg)
        else:
            raise RequestError(f"unknown op {op!r}")
        return {"id": rid, "ok": True, "result": result}
    except RequestError as e:
        return {"id": rid, "ok": False, "error": f"RequestError: {e}"}
    except Exception as e:  # noqa: BLE001
        return {"id": rid, "ok": False, "error": f"{type(e).__name__}: {e}"}


def serve(inp: TextIO, out: TextIO) -> None:
    while True:
        line = inp.readline()
        if not line:
            return
        if not line.strip():
            continue
        out.write(encode(handle(line)) + "\n")
        out.flush()


def main() -> None:
    proto_out = sys.stdout
    sys.stdout = sys.stderr
    try:
        serve(sys.stdin, proto_out)
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
