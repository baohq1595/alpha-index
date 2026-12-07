-- retail_ls@1.0.0 (7 Dec 2026): the venue's global long/short ACCOUNT ratio of a perp (all accounts, mostly retail),
-- as published every 5 minutes. Live sync stores each sample; the archive backfill stores one sample per hour (the
-- last of the hour), which is all the daily mean reads. ts = the sample's timestamp (UTC ms).
CREATE TABLE long_short_ratio (
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  ts INTEGER NOT NULL,
  ratio REAL NOT NULL,
  PRIMARY KEY (instrument_id, ts)
);
