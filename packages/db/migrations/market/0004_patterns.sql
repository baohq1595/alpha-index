-- WP-51: TA-Lib CDL* pattern names that fire on each frame's bar, as the worker reported them (JSON array).
-- NULL = computed before this migration (unknown), [] = none fired. Not part of frame_hash: older frames keep
-- their hashes, and patterns are a pure function of the same bars.
ALTER TABLE ta_frames ADD COLUMN patterns_json TEXT;
