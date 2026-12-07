-- trading.db 0007_inbox (web inbox): every message the desk sends the owner (alerts, cards with their buttons,
-- briefs, audits), kept so the web desk shows what Telegram shows, also when Telegram is off or blocked.
-- buttons_json: [{label, data}] as sent; answered_*: the reply to the button the owner pressed on the web.
CREATE TABLE inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  severity TEXT NOT NULL,
  msg_key TEXT,
  reply_to TEXT,
  audience TEXT NOT NULL,
  html TEXT NOT NULL,
  image BLOB,
  buttons_json TEXT,
  answered_at INTEGER,
  answer_html TEXT
);
CREATE INDEX inbox_ts ON inbox (ts);
