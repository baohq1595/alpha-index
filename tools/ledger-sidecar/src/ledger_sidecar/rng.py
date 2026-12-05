"""The ledger's seeded generator, so the sidecar's bootstrap and placebo use the TypeScript ledger's exact draws.

The ledger's generator is mulberry32 (packages/ledger/src/stats.ts `rng`). Its state is a counter: draw i (from 0)
depends only on a_i = seed + (i + 1) x 0x6D2B79F5 mod 2^32, so a block of draws is computed at once with numpy
uint64 arithmetic masked to 32 bits (Math.imul is the low 32 bits of the product). The placebo seeds each symbol with
seed XOR fnv1a(instrument), as `runPlacebo` does.
"""

from __future__ import annotations

import numpy as np

M32 = np.uint64(0xFFFFFFFF)
_STEP = 0x6D2B79F5


def mulberry32(seed: int, start: int, count: int) -> np.ndarray:
    """draws start .. start + count - 1 of rng(seed), as floats in [0, 1)"""
    i = np.arange(start + 1, start + count + 1, dtype=np.uint64)
    a = (np.uint64(seed & 0xFFFFFFFF) + i * np.uint64(_STEP)) & M32
    t = ((a ^ (a >> np.uint64(15))) * (a | np.uint64(1))) & M32
    t = t ^ ((t + (((t ^ (t >> np.uint64(7))) * (t | np.uint64(61))) & M32)) & M32)
    return ((t ^ (t >> np.uint64(14))) & M32).astype(np.float64) / 4_294_967_296.0


class Stream:
    """sequential draws of rng(seed), computed in blocks"""

    def __init__(self, seed: int, block: int = 1 << 16):
        self.seed = seed & 0xFFFFFFFF
        self.block = block
        self.pos = 0
        self.buf = np.empty(0)
        self.i = 0

    def next(self) -> float:
        if self.i >= len(self.buf):
            self.buf = mulberry32(self.seed, self.pos, self.block)
            self.pos += self.block
            self.i = 0
        v = float(self.buf[self.i])
        self.i += 1
        return v


def fnv1a(s: str) -> int:
    """32-bit FNV-1a over UTF-16 code units (JavaScript charCodeAt), as the ledger's placebo hashes a symbol"""
    h = 2166136261
    units = s.encode("utf-16-le")
    for k in range(0, len(units), 2):
        h = ((h ^ (units[k] | units[k + 1] << 8)) * 16777619) & 0xFFFFFFFF
    return h
