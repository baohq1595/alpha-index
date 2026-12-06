-- trading.db 0006_family_stats_venue (WP-45, R5): family statistics per venue. A family trades on more than one
-- venue (Binance USDT-M and Hyperliquid); its promotion to live on a venue needs the gate on that venue's trades.
-- venue '*' is every venue together: the row the kill rules and the owner's status changes read, as before.
-- SQLite cannot change a primary key in place, so the table is rebuilt; existing rows become '*'.
CREATE TABLE family_stats_new (
  family_version_id TEXT NOT NULL REFERENCES family_versions(id), venue TEXT NOT NULL DEFAULT '*', as_of_day INTEGER NOT NULL,
  n INTEGER NOT NULL, mean_r REAL, median_r REAL, trimmed_mean_r REAL, win_rate REAL,
  ci_low REAL, ci_high REAL, placebo_pctile REAL, beta_alpha_ann REAL, beta_alpha_t REAL,
  dsr REAL, mean_r_2x_cost REAL, sharpe_live REAL, gate_pass INTEGER NOT NULL, kill_flag TEXT, detail_json TEXT,
  PRIMARY KEY (family_version_id, venue, as_of_day)
);
INSERT INTO family_stats_new (family_version_id, venue, as_of_day, n, mean_r, median_r, trimmed_mean_r, win_rate, ci_low, ci_high,
  placebo_pctile, beta_alpha_ann, beta_alpha_t, dsr, mean_r_2x_cost, sharpe_live, gate_pass, kill_flag, detail_json)
  SELECT family_version_id, '*', as_of_day, n, mean_r, median_r, trimmed_mean_r, win_rate, ci_low, ci_high,
  placebo_pctile, beta_alpha_ann, beta_alpha_t, dsr, mean_r_2x_cost, sharpe_live, gate_pass, kill_flag, detail_json FROM family_stats;
DROP TABLE family_stats;
ALTER TABLE family_stats_new RENAME TO family_stats;
