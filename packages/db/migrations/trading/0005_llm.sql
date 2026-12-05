-- trading.db 0005_llm (R2 step 0): what the LLM layer stores beyond llm_calls. 0001 has llm_prices, llm_calls,
-- news_items, symbol_notes, memory_rules and the guardian_events verdict columns; these tables hold the outputs.

-- What a memo hit returns. Key = sha256(feature, model, promptVersion, renderVersion, renderedInput) with prices
-- bucketed to ticks and % moves to 0.25% bins (design, "Event-gated guardian").
CREATE TABLE llm_memo (
  memo_key TEXT PRIMARY KEY,
  feature TEXT NOT NULL,
  llm_call_id TEXT NOT NULL REFERENCES llm_calls(id),
  output_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Briefs at 07:05 and 19:05 ICT, and /brief on demand. source = 'template' when the LLM was capped or failed.
CREATE TABLE briefs (
  id TEXT PRIMARY KEY,
  slot TEXT NOT NULL CHECK (slot IN ('am','pm','adhoc')),
  t INTEGER NOT NULL,
  render_version INTEGER NOT NULL,
  text TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('llm','template')),
  llm_call_id TEXT REFERENCES llm_calls(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX briefs_t ON briefs (t);

-- /audit SYM: bull and bear (separate calls, no shared history) and a judge on another model. Arguments cite level
-- and event ids (full ids, resolved from the printed refs); code renders the prices.
CREATE TABLE audits (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  t INTEGER NOT NULL,
  snapshot_hash TEXT NOT NULL,
  render_version INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok','queued','failed')),
  bull_json TEXT, bear_json TEXT, judge_json TEXT,
  bull_call_id TEXT REFERENCES llm_calls(id),
  bear_call_id TEXT REFERENCES llm_calls(id),
  judge_call_id TEXT REFERENCES llm_calls(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX audits_symbol_t ON audits (symbol, t);

-- Chat turns (web dock). The last 6 turns go into the prompt; older ones are compacted into symbol_notes.
-- provider_state_json keeps what a provider needs back next turn (Gemini thought signatures).
CREATE TABLE chat_messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  symbol TEXT,
  role TEXT NOT NULL CHECK (role IN ('user','assistant','tool')),
  content TEXT NOT NULL,
  tool_name TEXT, tool_call_id TEXT,
  llm_call_id TEXT REFERENCES llm_calls(id),
  provider_state_json TEXT,
  compacted INTEGER NOT NULL DEFAULT 0,
  ts INTEGER NOT NULL
);
CREATE INDEX chat_messages_conv ON chat_messages (conversation_id, ts);
