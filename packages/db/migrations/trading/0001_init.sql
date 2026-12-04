-- paper.db and live.db 0001_init (identical schema; design: Data model)
CREATE TABLE families (
  id TEXT PRIMARY KEY, description TEXT NOT NULL, n_trials INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE family_versions (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  params_json TEXT NOT NULL, universe TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('research','paper','live_half','live','paused','killed')),
  backtest_sharpe REAL, created_at INTEGER NOT NULL, status_changed_at INTEGER NOT NULL
);

CREATE TABLE signals (
  id TEXT PRIMARY KEY,
  family_version_id TEXT NOT NULL REFERENCES family_versions(id),
  symbol TEXT NOT NULL, venue TEXT NOT NULL, side TEXT NOT NULL CHECK (side IN ('long','short')),
  bar_close_time INTEGER NOT NULL, snapshot_hash TEXT NOT NULL, payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX signals_family_time ON signals (family_version_id, bar_close_time);

CREATE TABLE plan_cards (
  id TEXT PRIMARY KEY,
  signal_id TEXT REFERENCES signals(id),
  symbol TEXT NOT NULL, venue TEXT NOT NULL, side TEXT NOT NULL,
  entry_ref TEXT NOT NULL, stop_ref TEXT NOT NULL, target_refs_json TEXT NOT NULL,
  entry_price TEXT NOT NULL, stop_price TEXT NOT NULL, target_prices_json TEXT NOT NULL,
  qty TEXT, leverage INTEGER, risk_pct REAL, risk_amount TEXT, exp_cost_r REAL, liq_dist_pct REAL,
  verdict TEXT NOT NULL CHECK (verdict IN ('ok','rejected')), reject_codes_json TEXT,
  thesis TEXT, invalidation TEXT, drafted_by TEXT NOT NULL CHECK (drafted_by IN ('rule','owner','llm')),
  snapshot_hash TEXT NOT NULL, risk_config_version INTEGER NOT NULL,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);

CREATE TABLE approvals (
  id INTEGER PRIMARY KEY, card_id TEXT NOT NULL REFERENCES plan_cards(id),
  decision TEXT NOT NULL CHECK (decision IN ('approve','reject','expired','auto_paper')),
  channel TEXT NOT NULL CHECK (channel IN ('telegram','web','auto')),
  decided_at INTEGER NOT NULL, latency_ms INTEGER, refused_reason TEXT
);

CREATE TABLE trades (
  id TEXT PRIMARY KEY,
  card_id TEXT REFERENCES plan_cards(id),
  family_version_id TEXT REFERENCES family_versions(id),
  symbol TEXT NOT NULL, venue TEXT NOT NULL, side TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('planned','approved','entering','protecting','open','exiting','closed','cancelled','expired','emergency')),
  qty TEXT, avg_entry TEXT, avg_exit TEXT, risk_amount TEXT NOT NULL,
  opened_at INTEGER, closed_at INTEGER,
  exit_reason TEXT CHECK (exit_reason IN ('stop','target','trail','time','rule','owner','panic','emergency','liquidation','adl','delisting','external')),
  gross_pnl TEXT, fee_entry TEXT, fee_exit TEXT, slip_entry TEXT, slip_exit TEXT, funding_total TEXT,
  net_pnl TEXT, gross_r REAL, net_r REAL, delay_cost_r REAL, mae_r REAL, mfe_r REAL,
  followed_plan INTEGER CHECK (followed_plan IN (0,1))
);
CREATE INDEX trades_family_closed ON trades (family_version_id, closed_at);
CREATE INDEX trades_open ON trades (state) WHERE state NOT IN ('closed','cancelled','expired');

CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  trade_id TEXT NOT NULL REFERENCES trades(id),
  client_id TEXT NOT NULL UNIQUE,
  exchange_id TEXT, venue_client_id TEXT,
  is_trigger INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL CHECK (role IN ('en','sl','tp1','tp2','x')),
  type TEXT NOT NULL, side TEXT NOT NULL, tif TEXT, price TEXT, trigger_price TEXT, qty TEXT,
  reduce_only INTEGER NOT NULL DEFAULT 0, close_position INTEGER NOT NULL DEFAULT 0, working_type TEXT,
  state TEXT NOT NULL CHECK (state IN ('intent','submitting','unknown','working','partially_filled','filled','cancelled','rejected','expired','triggered')),
  last_error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX orders_trade ON orders (trade_id);

CREATE TABLE fills (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  price TEXT NOT NULL, qty TEXT NOT NULL, fee TEXT NOT NULL, fee_asset TEXT NOT NULL,
  is_maker INTEGER NOT NULL, mid_at_decision TEXT, ts INTEGER NOT NULL
);

CREATE TABLE funding_payments (
  trade_id TEXT NOT NULL REFERENCES trades(id), funding_time INTEGER NOT NULL,
  rate TEXT NOT NULL, amount TEXT NOT NULL,
  PRIMARY KEY (trade_id, funding_time)
);

CREATE TABLE guardian_events (
  id TEXT PRIMARY KEY,
  trade_id TEXT NOT NULL REFERENCES trades(id),
  kind TEXT NOT NULL CHECK (kind IN ('stop_near','invalidation_hit','invalidation_near','target_touched','funding_flip','funding_extreme','vol_anomaly','delist_notice','unlock_near','risk_state','stale_feed')),
  detail_json TEXT NOT NULL, ts INTEGER NOT NULL,
  llm_call_id TEXT, llm_verdict TEXT CHECK (llm_verdict IN ('HOLD','TIGHTEN','TAKE_PARTIAL','INVALIDATED')),
  notified INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE equity_snapshots (ts INTEGER PRIMARY KEY, equity TEXT NOT NULL, peak TEXT NOT NULL, heat_pct REAL NOT NULL);

CREATE TABLE risk_config (
  version INTEGER PRIMARY KEY, config_json TEXT NOT NULL, changed_by TEXT NOT NULL, changed_at INTEGER NOT NULL
);
CREATE TABLE risk_state_log (
  id INTEGER PRIMARY KEY, from_state TEXT NOT NULL, to_state TEXT NOT NULL, reason TEXT NOT NULL, actor TEXT NOT NULL, ts INTEGER NOT NULL
);

CREATE TABLE family_stats (
  family_version_id TEXT NOT NULL REFERENCES family_versions(id), as_of_day INTEGER NOT NULL,
  n INTEGER NOT NULL, mean_r REAL, median_r REAL, trimmed_mean_r REAL, win_rate REAL,
  ci_low REAL, ci_high REAL, placebo_pctile REAL, beta_alpha_ann REAL, beta_alpha_t REAL,
  dsr REAL, mean_r_2x_cost REAL, sharpe_live REAL, gate_pass INTEGER NOT NULL, kill_flag TEXT,
  PRIMARY KEY (family_version_id, as_of_day)
);

CREATE TABLE fee_schedule (
  venue TEXT NOT NULL, liquidity TEXT NOT NULL CHECK (liquidity IN ('maker','taker')),
  rate TEXT NOT NULL, bnb_discount REAL NOT NULL, effective_from INTEGER NOT NULL,
  PRIMARY KEY (venue, liquidity, effective_from)
);

CREATE TABLE llm_prices (
  provider TEXT NOT NULL, model TEXT NOT NULL, effective_from INTEGER NOT NULL,
  usd_per_m_input REAL NOT NULL, usd_per_m_cached REAL NOT NULL, usd_per_m_output REAL NOT NULL,
  PRIMARY KEY (provider, model, effective_from)
);
CREATE TABLE llm_calls (
  id TEXT PRIMARY KEY,
  feature TEXT NOT NULL, symbol TEXT, event_id TEXT, idempotency_key TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL, model TEXT NOT NULL, prompt_version TEXT NOT NULL, render_version INTEGER,
  snapshot_hash TEXT, memo_hit INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER, cached_input_tokens INTEGER, output_tokens INTEGER, reasoning_tokens INTEGER,
  cost_usd REAL, latency_ms INTEGER,
  outcome TEXT NOT NULL CHECK (outcome IN ('ok','schema_fail','number_mismatch','timeout','fallback','cap_blocked','error')),
  ts INTEGER NOT NULL
);
CREATE INDEX llm_calls_feature_day ON llm_calls (feature, ts);

CREATE TABLE news_items (
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL, published_at INTEGER NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('listing','delisting','unlock','hack','partnership','regulatory','macro','other')),
  sentiment TEXT NOT NULL CHECK (sentiment IN ('neg','neutral','pos')),
  entities_json TEXT NOT NULL, raw_ref TEXT NOT NULL
);

CREATE TABLE symbol_notes (symbol TEXT PRIMARY KEY, notes TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE memory_rules (id INTEGER PRIMARY KEY, rule TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);

CREATE TABLE job_runs (job TEXT PRIMARY KEY, last_ok_at INTEGER, last_error TEXT, last_error_at INTEGER);
CREATE TABLE audit_log (id INTEGER PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, detail_json TEXT, ts INTEGER NOT NULL);
