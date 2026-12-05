"""Compare the TypeScript ledger's export with the sidecar's report, statistic by statistic.

Tolerances:
- integers, booleans, strings and the settings: exact;
- every other statistic, the bootstrap CI and the placebo included: |TS - Python| <= 1e-12 + 1e-9 x max(|TS|, |Python|),
  i.e. equal up to floating-point rounding (summation order, library vs hand-written formulas). The bootstrap and the
  placebo are deterministic here because both sides draw from the ledger's seeded generator (see rng.py);
- None (a statistic that is not defined, e.g. NaN or no alpha) only matches None;
- reconciliation (sidecar only): trades rebuilt from fills and funding payments vs the stored trade columns, net R
  within 1e-12 and money columns within 1e-18.
"""

from __future__ import annotations

import math

REL_TOL = 1e-9
ABS_TOL = 1e-12
RECON_TOL = {"max_net_r_diff": 1e-12, "max_money_column_diff": 1e-18}


def _close(a, b) -> tuple[bool, float | None]:
    if a is None or b is None:
        return a is None and b is None, None
    if isinstance(a, bool) or isinstance(b, bool) or isinstance(a, str) or isinstance(b, str):
        return a == b, None
    d = abs(float(a) - float(b))
    if isinstance(a, int) and isinstance(b, int):
        return a == b, d
    if not (math.isfinite(a) and math.isfinite(b)):
        return a == b, None
    return d <= ABS_TOL + REL_TOL * max(abs(a), abs(b)), d


def compare(ts: dict, py: dict) -> list[dict]:
    rows: list[dict] = []
    tv = {v["version"]: v for v in ts["versions"]}
    pv = {v["version"]: v for v in py["versions"]}
    for version in sorted(set(tv) | set(pv)):
        if version not in tv or version not in pv:
            rows.append({"version": version, "kind": "version", "name": "present", "ts": version in tv, "py": version in pv, "diff": None, "pass": False})
            continue
        t, p = tv[version], pv[version]
        for kind in ("settings", "stats"):
            for name in list(t[kind]) + [k for k in p[kind] if k not in t[kind]]:
                a, b = t[kind].get(name, "missing"), p[kind].get(name, "missing")
                if kind == "settings":
                    ok, d = a == b, None
                else:
                    ok, d = _close(a, b)
                rows.append({"version": version, "kind": kind, "name": name, "ts": a, "py": b, "diff": d, "pass": ok})
        for name, tol in RECON_TOL.items():
            v = p["reconciliation"][name]
            rows.append({"version": version, "kind": "reconciliation", "name": name, "ts": None, "py": v, "diff": v, "pass": v <= tol})
    return rows


def _fmt(x) -> str:
    if x is None:
        return "-"
    if isinstance(x, bool) or isinstance(x, str) or isinstance(x, int):
        return str(x)
    return f"{x:.10g}"


def table(rows: list[dict]) -> str:
    head = f"{'version':14s} {'statistic':26s} {'TS':>20s} {'Python':>20s} {'diff':>10s}  ok"
    lines = [head, "-" * len(head)]
    for r in rows:
        lines.append(f"{r['version']:14s} {r['name']:26s} {_fmt(r['ts']):>20s} {_fmt(r['py']):>20s} {_fmt(r['diff']):>10s}  {'pass' if r['pass'] else 'FAIL'}")
    bad = [r for r in rows if not r["pass"]]
    worst = max((r for r in rows if r["kind"] == "stats" and r["diff"] is not None), key=lambda r: r["diff"], default=None)
    lines.append("")
    lines.append(f"{len(rows) - len(bad)}/{len(rows)} pass; tolerance |TS - Python| <= {ABS_TOL:g} + {REL_TOL:g} x |value| (integers, booleans, settings exact)")
    if worst:
        lines.append(f"largest difference: {worst['name']} ({worst['version']}) {worst['diff']:.3g}")
    if bad:
        lines.append("FAIL: " + ", ".join(f"{r['version']} {r['name']}" for r in bad))
    return "\n".join(lines)
