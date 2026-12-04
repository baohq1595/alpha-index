-- trading.db 0002_families (WP-11; design: Signal families and edge ledger)
-- Every family version names the analysis version it was tested on (R1 exit), and a signal records the timeframe
-- whose close produced it. A signal id is a hash of (family version, instrument, tf, bar close), so a re-run of the
-- same bar never writes a second row.
ALTER TABLE family_versions ADD COLUMN analysis_version TEXT;
ALTER TABLE signals ADD COLUMN tf TEXT;
