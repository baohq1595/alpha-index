-- market.db 0001_init (design: Data model). PRAGMAs are set by the connection, not here.
CREATE TABLE venues (
  id TEXT PRIMARY KEY,
  adapter TEXT NOT NULL, capabilities_json TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

CREATE TABLE instruments (
  id TEXT PRIMARY KEY,
  venue TEXT NOT NULL REFERENCES venues(id),
  venue_symbol TEXT NOT NULL,
  venue_asset_index INTEGER,
  market TEXT NOT NULL CHECK (market IN ('perp','spot','alpha')),
  canonical TEXT NOT NULL,
  base TEXT NOT NULL, quote TEXT NOT NULL, settle TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('trading','halted','delisting','delisted')),
  tick_size TEXT NOT NULL, step_size TEXT NOT NULL, min_notional TEXT NOT NULL,
  max_sig_figs INTEGER, max_price_decimals INTEGER, max_leverage INTEGER,
  onboard_at INTEGER, updated_at INTEGER NOT NULL,
  UNIQUE (venue, venue_symbol)
);
CREATE INDEX instruments_canonical ON instruments (canonical);

CREATE TABLE candles (
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  tf TEXT NOT NULL CHECK (tf IN ('15m','1h','4h','1d','1w')),
  open_time INTEGER NOT NULL, close_time INTEGER NOT NULL,
  open TEXT NOT NULL, high TEXT NOT NULL, low TEXT NOT NULL, close TEXT NOT NULL,
  volume TEXT NOT NULL, quote_volume TEXT NOT NULL, taker_buy_quote TEXT,
  ingested_at INTEGER NOT NULL,
  PRIMARY KEY (instrument_id, tf, open_time, ingested_at)
);
CREATE INDEX candles_lookup ON candles (instrument_id, tf, close_time);

CREATE TABLE funding_rates (
  instrument_id TEXT NOT NULL REFERENCES instruments(id), funding_time INTEGER NOT NULL,
  rate TEXT NOT NULL, mark_price TEXT,
  interval_h INTEGER NOT NULL,
  ingested_at INTEGER NOT NULL,
  PRIMARY KEY (instrument_id, funding_time)
);

CREATE TABLE open_interest (
  instrument_id TEXT NOT NULL REFERENCES instruments(id), ts INTEGER NOT NULL,
  oi_contracts TEXT NOT NULL, oi_usd TEXT NOT NULL,
  PRIMARY KEY (instrument_id, ts)
);

CREATE TABLE depth_samples (
  instrument_id TEXT NOT NULL REFERENCES instruments(id), ts INTEGER NOT NULL,
  mid TEXT NOT NULL, spread_bps REAL NOT NULL, depth_1pct_usd TEXT NOT NULL, depth_2pct_usd TEXT NOT NULL,
  PRIMARY KEY (instrument_id, ts)
);

CREATE TABLE listings (
  id INTEGER PRIMARY KEY, instrument_id TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('listed','delist_notice','delisted','alpha_to_spot','alpha_to_perp')),
  event_at INTEGER NOT NULL, announced_at INTEGER, source TEXT NOT NULL, source_url TEXT,
  UNIQUE (instrument_id, event, event_at)
);

CREATE TABLE unlocks (
  id INTEGER PRIMARY KEY, canonical TEXT NOT NULL, unlock_at INTEGER NOT NULL,
  pct_supply REAL NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('team','investor','other')),
  source TEXT NOT NULL, ingested_at INTEGER NOT NULL
);
CREATE INDEX unlocks_upcoming ON unlocks (canonical, unlock_at);

CREATE TABLE context_blocks (
  source TEXT NOT NULL,
  block TEXT NOT NULL CHECK (block IN ('deriv_agg','news','onchain','unlocks','sentiment')),
  canonical TEXT NOT NULL,
  as_of INTEGER NOT NULL, payload_json TEXT NOT NULL, ingested_at INTEGER NOT NULL,
  PRIMARY KEY (source, block, canonical, as_of)
);
CREATE INDEX context_latest ON context_blocks (block, canonical, as_of);

CREATE TABLE universe_members (
  universe TEXT NOT NULL,
  instrument_id TEXT NOT NULL, valid_from INTEGER NOT NULL, valid_to INTEGER,
  PRIMARY KEY (universe, instrument_id, valid_from)
);
