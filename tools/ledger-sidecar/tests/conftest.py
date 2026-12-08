"""The ledger-check fixture: a trend@1.0.0 backtest on the committed BTC/ETH daily bars, built once per session by
tools/ledger-check/test/build-fixture.ts. Tests that need it (or the TS side) skip when node or the pnpm install is missing."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[3]
BUILD = "tools/ledger-check/test/build-fixture.ts"


def node_missing() -> str | None:
    if shutil.which("node") is None:
        return "node is not on PATH: the TS side of the ledger check cannot run"
    if not (REPO_ROOT / "node_modules" / "tsx").exists():
        return "node_modules/tsx is missing: run `pnpm install` at the repo root"
    return None


@pytest.fixture(scope="session")
def fixture_dbs(tmp_path_factory) -> dict[str, Path]:
    reason = node_missing()
    if reason:
        pytest.skip(reason)
    d = tmp_path_factory.mktemp("ledger-fixture")
    subprocess.run(["node", "--import", "tsx", BUILD, str(d)], cwd=REPO_ROOT, check=True, capture_output=True)
    return {"trading": d / "trading.db", "market": d / "market.db"}


@pytest.fixture(scope="session")
def fixture_dbs_4h(tmp_path_factory) -> dict[str, Path]:
    """the same, for a 4h family (build-fixture.ts --tf 4h): the placebo on 4h bars"""
    reason = node_missing()
    if reason:
        pytest.skip(reason)
    d = tmp_path_factory.mktemp("ledger-fixture-4h")
    subprocess.run(["node", "--import", "tsx", BUILD, str(d), "--tf", "4h"], cwd=REPO_ROOT, check=True, capture_output=True)
    return {"trading": d / "trading.db", "market": d / "market.db"}
