-- WP-15: unlock imports are idempotent. One row per coin, time, kind and source; re-importing the same file adds nothing.
DELETE FROM unlocks WHERE id NOT IN (SELECT min(id) FROM unlocks GROUP BY canonical, unlock_at, kind, source);
CREATE UNIQUE INDEX unlocks_unique ON unlocks (canonical, unlock_at, kind, source);
