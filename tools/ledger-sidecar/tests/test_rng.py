"""The sidecar's generator reproduces the TS ledger's draws (values printed by packages/ledger/src/stats.ts `rng`)."""

from ledger_sidecar.rng import Stream, fnv1a, mulberry32

TS = {
    1: [0.6270739405881613, 0.002735721180215478, 0.5274470399599522, 0.9810509674716741, 0.9683778982143849, 0.281103502959013],
    4: [0.9236361971125007, 0.33304587937891483, 0.2216679009143263, 0.08184101991355419, 0.23399724275805056, 0.5084968542214483],
    0xDEADBEEF: [0.9413696140982211, 0.26719574979506433, 0.772033357527107, 0.35816076025366783, 0.47554167779162526, 0.8382313968613744],
    -5: [0.48384718922898173, 0.05296749505214393, 0.9390332337934524, 0.7963776015676558, 0.9763057488016784, 0.847053894540295],
}


def test_mulberry32_matches_the_ts_generator_bit_for_bit():
    for seed, want in TS.items():
        assert mulberry32(seed, 0, 6).tolist() == want
        assert mulberry32(seed, 2, 3).tolist() == want[2:5]


def test_stream_crosses_block_boundaries():
    s = Stream(4, block=4)
    assert [s.next() for _ in range(6)] == TS[4]


def test_symbol_hash_matches_the_placebo_hash():
    assert fnv1a("binance-usdm:BTCUSDT") == 253520170
    assert fnv1a("binance-usdm:ETHUSDT") == 3239369262
    assert fnv1a("") == 2166136261
