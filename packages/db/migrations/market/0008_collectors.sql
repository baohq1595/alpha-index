-- Attention radar AR-5 (docs/plans/attention-radar.md §7): live-only collectors. Nothing archives these, so they are
-- recorded from the moment the server runs them. All three tables are append-only: a row, once written, never changes.

-- Liquidations per instrument per 5-minute bucket, one row per instrument with at least one print in the bucket.
-- Sums are lower bounds: the venue's stream sends at most one print per symbol per second (`sampling`).
CREATE TABLE liquidations_5m (
  instrument_id TEXT NOT NULL,
  bucket_start INTEGER NOT NULL,
  long_count INTEGER NOT NULL,
  long_usd TEXT NOT NULL,
  short_count INTEGER NOT NULL,
  short_usd TEXT NOT NULL,
  source TEXT NOT NULL,
  final_at INTEGER NOT NULL,
  PRIMARY KEY (instrument_id, bucket_start)
);
CREATE INDEX liquidations_5m_bucket ON liquidations_5m (bucket_start);

-- One row per venue and bucket the collector saw: how long the stream was connected in it. A bucket with no row, or
-- one connected for less than the whole bucket, has unknown liquidations (not zero).
CREATE TABLE liquidation_coverage (
  venue TEXT NOT NULL,
  bucket_start INTEGER NOT NULL,
  connected_ms INTEGER NOT NULL,
  prints INTEGER NOT NULL,
  sampling TEXT NOT NULL,
  final_at INTEGER NOT NULL,
  PRIMARY KEY (venue, bucket_start)
);

-- Alpha token list snapshots (open item 28): the trading facts of every live token every 15 minutes, keyed by the
-- venue's token id. as_of is the 15-minute slot; a second write for a slot is ignored.
CREATE TABLE alpha_snapshots (
  as_of INTEGER NOT NULL,
  alpha_id TEXT NOT NULL,
  price TEXT,
  volume_24h TEXT,
  trades_24h INTEGER,
  liquidity_usd TEXT,
  mcap_usd TEXT,
  holders INTEGER,
  listing_cex INTEGER,
  on_cex INTEGER NOT NULL,
  ingested_at INTEGER NOT NULL,
  PRIMARY KEY (as_of, alpha_id)
);
CREATE INDEX alpha_snapshots_token ON alpha_snapshots (alpha_id, as_of);
