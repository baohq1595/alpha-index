-- trading.db 0009_guardian_fading: the 'fading' guardian kind (an open trade losing its move before the target; fade.ts
-- in the guardian). SQLite cannot change a CHECK constraint, so the table is rebuilt with the same columns and rows.
CREATE TABLE guardian_events_new (
  id TEXT PRIMARY KEY,
  trade_id TEXT NOT NULL REFERENCES trades(id),
  kind TEXT NOT NULL CHECK (kind IN ('stop_near','invalidation_hit','invalidation_near','target_touched','funding_flip','funding_extreme','vol_anomaly','delist_notice','unlock_near','risk_state','stale_feed','fading')),
  detail_json TEXT NOT NULL, ts INTEGER NOT NULL,
  llm_call_id TEXT, llm_verdict TEXT CHECK (llm_verdict IN ('HOLD','TIGHTEN','TAKE_PARTIAL','INVALIDATED')),
  notified INTEGER NOT NULL DEFAULT 0
);
INSERT INTO guardian_events_new (id, trade_id, kind, detail_json, ts, llm_call_id, llm_verdict, notified)
  SELECT id, trade_id, kind, detail_json, ts, llm_call_id, llm_verdict, notified FROM guardian_events;
DROP TABLE guardian_events;
ALTER TABLE guardian_events_new RENAME TO guardian_events;
