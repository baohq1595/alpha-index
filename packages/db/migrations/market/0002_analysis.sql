-- market.db 0002_analysis (design: Market analysis; D15)
CREATE TABLE analysis_versions (
  version TEXT PRIMARY KEY,
  spec_json TEXT NOT NULL,
  adapters_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE ta_frames (
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  tf TEXT NOT NULL CHECK (tf IN ('15m','1h','4h','1d','1w')),
  close_time INTEGER NOT NULL,
  version TEXT NOT NULL REFERENCES analysis_versions(version),
  values_json TEXT NOT NULL,
  structure TEXT NOT NULL CHECK (structure IN ('up','down','range','unknown')),
  warm INTEGER NOT NULL,
  frame_hash TEXT NOT NULL,
  computed_at INTEGER NOT NULL,
  PRIMARY KEY (instrument_id, tf, close_time, version)
);

CREATE TABLE structure_events (
  id TEXT NOT NULL,
  version TEXT NOT NULL REFERENCES analysis_versions(version),
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  tf TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('swing_high','swing_low','bos_up','bos_down','choch_up','choch_down',
                                     'fvg_up','fvg_down','fvg_filled','sweep_high','sweep_low')),
  drawn_at INTEGER NOT NULL,
  final_at INTEGER NOT NULL CHECK (final_at >= drawn_at),
  price TEXT NOT NULL, top TEXT, bottom TEXT,
  level_id TEXT,
  PRIMARY KEY (id, version)
);
CREATE INDEX structure_events_asof ON structure_events (instrument_id, tf, version, final_at);
