-- Attention radar (docs/plans/attention-radar.md, AR-1/3/4).
-- Trade count per bar (Binance klines give it; NULL for rows stored before this migration and for venues without it).
ALTER TABLE candles ADD COLUMN trades INTEGER;

-- AR-3: circulating supply and market cap per instrument, from the venue's own data (Binance openInterestHist
-- CMCCirculatingSupply for perps, the Alpha token list's marketCap). Append-only, one row per instrument and day.
CREATE TABLE market_caps (
  instrument_id TEXT NOT NULL,
  as_of INTEGER NOT NULL,
  supply TEXT,
  price TEXT,
  mcap_usd TEXT NOT NULL,
  source TEXT NOT NULL,
  ingested_at INTEGER NOT NULL,
  PRIMARY KEY (instrument_id, as_of)
);

-- AR-4: the radar's features per instrument at each close (one row per bar, version and close) and its events.
-- Both are append-only; final_at is the close they describe (nothing is rewritten after it).
CREATE TABLE attention_frames (
  instrument_id TEXT NOT NULL,
  tf TEXT NOT NULL,
  close_time INTEGER NOT NULL,
  version TEXT NOT NULL,
  features_json TEXT NOT NULL,
  final_at INTEGER NOT NULL,
  PRIMARY KEY (instrument_id, tf, close_time, version)
);
CREATE INDEX attention_frames_close ON attention_frames (tf, close_time);

CREATE TABLE attention_events (
  id TEXT PRIMARY KEY,
  instrument_id TEXT NOT NULL,
  tf TEXT NOT NULL,
  close_time INTEGER NOT NULL,
  version TEXT NOT NULL,
  label TEXT NOT NULL,
  trigger TEXT NOT NULL,
  facts_json TEXT NOT NULL,
  final_at INTEGER NOT NULL,
  UNIQUE (instrument_id, tf, close_time, version)
);
CREATE INDEX attention_events_inst ON attention_events (instrument_id, close_time);
CREATE INDEX attention_events_close ON attention_events (close_time);
