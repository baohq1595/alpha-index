-- WP-35 Alpha watch: the last state seen of every Alpha token, keyed by the venue's token id (one symbol can name
-- several tokens). spot_symbol / perp_symbol are the matched spot and perp markets once one exists; a NULL that becomes
-- set is a graduation. Graduation, listing and delisting events go to `listings` (alpha_to_spot, alpha_to_perp).
CREATE TABLE alpha_tokens (
  alpha_id TEXT PRIMARY KEY,
  instrument_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  chain TEXT NOT NULL,
  contract TEXT,
  listed_at INTEGER,
  live INTEGER NOT NULL,
  on_cex INTEGER NOT NULL,
  stock INTEGER NOT NULL,
  spot_symbol TEXT,
  perp_symbol TEXT,
  liquidity_usd TEXT,
  holders INTEGER,
  first_seen INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
