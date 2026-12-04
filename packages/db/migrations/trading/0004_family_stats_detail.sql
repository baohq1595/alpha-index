-- trading.db 0004_family_stats_detail (WP-18): the daily ledger job stores what the columns do not: the gate's checks
-- with their thresholds (the sample size needed depends on the mean and spread), the kill rules' reasons, and the
-- backtest reference they compared against.
ALTER TABLE family_stats ADD COLUMN detail_json TEXT;
