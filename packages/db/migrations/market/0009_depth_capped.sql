-- Open item 13 (8 Dec 2026): a depth band the fetched book does not reach is a lower bound, not the depth. The sample
-- now reads a 1,000-level book; when the deeper side's last level still sits inside the band, the band is stored as
-- capped (1) and views print it as "≥". Rows from before stay 0 (500-level books: majors' bands were capped unflagged).
ALTER TABLE depth_samples ADD COLUMN depth_1pct_capped INTEGER NOT NULL DEFAULT 0;
ALTER TABLE depth_samples ADD COLUMN depth_2pct_capped INTEGER NOT NULL DEFAULT 0;
