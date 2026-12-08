-- Venue announcements (open items 15 and 28, spike S5). One row per article the watcher read, whatever the parse gave:
-- parsed, partial (a time could not be read), failed (no symbol), ignored (not a market listing or delisting) or
-- unrecognised (a title the parser does not know). Parsed notices also go to `listings` with announced_at =
-- published_at. Append-only: an article, once stored, is never parsed again.
CREATE TABLE announcements (
  source TEXT NOT NULL,
  id TEXT NOT NULL,
  catalog TEXT NOT NULL,
  title TEXT NOT NULL,
  published_at INTEGER NOT NULL,
  url TEXT,
  kind TEXT NOT NULL,
  parse_status TEXT NOT NULL CHECK (parse_status IN ('parsed','partial','failed','ignored','unrecognised')),
  parse_note TEXT,
  targets_json TEXT NOT NULL,
  -- the instruments the targets matched and the listing events written for them
  applied_json TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (source, id)
);
CREATE INDEX announcements_published ON announcements (published_at);
