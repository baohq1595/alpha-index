"""ledger-sidecar: the family statistics recomputed from a trading DB (read-only), and the check against the TS ledger.

  ledger-sidecar stats --trading-db <path> --market-db <path> [options]    the sidecar's statistics as JSON
  ledger-sidecar check --trading-db <path> --market-db <path> [options]    run both sides, print the comparison
  options: --family <version> --from <day> --to <day> --risk-pct 0.5 --n-trials N --placebo 1000 --bootstrap 10000 --seed 1
           --trial-sharpes 0.03,0.05 (daily Sharpes of the family's other versions, for V[SR] across trials)
  check only: --ts-json <file> (a saved TS export instead of running node) --json-out <file>

From the repo root: `pnpm ledger-check -- --trading-db <path> --market-db <path>`. Exit code 1 when any statistic fails.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from .compare import compare, table
from .report import ledger_report

REPO_ROOT = Path(__file__).resolve().parents[4]
TS_CLI = "tools/ledger-check/src/cli.ts"


def _parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="ledger-sidecar", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    for name in ("stats", "check"):
        s = sub.add_parser(name)
        s.add_argument("--trading-db", required=True)
        s.add_argument("--market-db", required=True)
        s.add_argument("--family")
        s.add_argument("--from", dest="from_")
        s.add_argument("--to")
        s.add_argument("--risk-pct", type=float)
        s.add_argument("--n-trials", type=int)
        s.add_argument("--placebo", type=int)
        s.add_argument("--bootstrap", type=int)
        s.add_argument("--seed", type=int)
        s.add_argument("--trial-sharpes")
        if name == "check":
            s.add_argument("--ts-json", help="a saved TS export (tools/ledger-check/src/cli.ts --out) instead of running node")
            s.add_argument("--json-out", help="write the comparison rows as JSON")
            s.add_argument("--node", default="node")
    return p


def _opts(a: argparse.Namespace) -> dict:
    o = {"family": a.family, "start": a.from_, "end": a.to, "risk_pct": a.risk_pct, "n_trials": a.n_trials,
         "placebo": a.placebo, "bootstrap": a.bootstrap, "seed": a.seed, "trial_sharpes": a.trial_sharpes}
    return {k: v for k, v in o.items() if v is not None}


def run_ts(a: argparse.Namespace) -> dict:
    """the TS export, by running tools/ledger-check/src/cli.ts with node from the repo root"""
    args = ["--trading-db", str(Path(a.trading_db).resolve()), "--market-db", str(Path(a.market_db).resolve())]
    for flag, v in (("--family", a.family), ("--from", a.from_), ("--to", a.to), ("--risk-pct", a.risk_pct), ("--n-trials", a.n_trials),
                    ("--placebo", a.placebo), ("--bootstrap", a.bootstrap), ("--seed", a.seed), ("--trial-sharpes", a.trial_sharpes)):
        if v is not None:
            args += [flag, str(v)]
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "ts.json"
        subprocess.run([a.node, "--import", "tsx", TS_CLI, *args, "--out", str(out)], cwd=REPO_ROOT, check=True)
        return json.loads(out.read_text())


def main(argv: list[str] | None = None) -> int:
    # pnpm forwards the `--` that separates its own arguments
    a = _parser().parse_args([x for x in (sys.argv[1:] if argv is None else argv) if x != "--"])
    py = ledger_report(a.trading_db, a.market_db, **_opts(a))
    if a.cmd == "stats":
        json.dump(py, sys.stdout, indent=1, default=float)
        sys.stdout.write("\n")
        return 0
    ts = json.loads(Path(a.ts_json).read_text()) if a.ts_json else run_ts(a)
    rows = compare(ts, py)
    print(table(rows))
    if a.json_out:
        Path(a.json_out).write_text(json.dumps(rows, indent=1))
    return 0 if all(r["pass"] for r in rows) else 1


if __name__ == "__main__":
    sys.exit(main())
