"""Library imports in one place.

smartmoneyconcepts prints a banner to stdout on import unless SMC_CREDIT=0; stdout is the protocol channel,
so the banner is switched off and anything else printed during import goes to stderr.
"""
from __future__ import annotations

import contextlib
import os
import sys

os.environ["SMC_CREDIT"] = "0"

with contextlib.redirect_stdout(sys.stderr):
    import numpy as np  # noqa: F401
    import pandas as pd  # noqa: F401
    import talib  # noqa: F401
    from market_profile import MarketProfile  # noqa: F401
    from smartmoneyconcepts import smc  # noqa: F401

__all__ = ["np", "pd", "talib", "MarketProfile", "smc"]
