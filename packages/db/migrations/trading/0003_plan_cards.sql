-- trading.db 0003_plan_cards (WP-16; design: plan cards, approval card flow)
-- A card's lifecycle after the risk verdict: rejected by the engine, pending an approval, executed (trade_id), refused
-- at approval (drift, TTL or a failed re-check), expired unanswered, or declined by the owner. `nonce` rides in the
-- button's callback_data so a stale or forged tap cannot act on a card. `detail_json` keeps what the columns do not
-- (multipliers, rejections, heat, the mid at decision).
ALTER TABLE plan_cards ADD COLUMN family_version_id TEXT;
ALTER TABLE plan_cards ADD COLUMN nonce TEXT;
ALTER TABLE plan_cards ADD COLUMN status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('rejected','pending','executed','refused','expired','declined'));
ALTER TABLE plan_cards ADD COLUMN trade_id TEXT;
ALTER TABLE plan_cards ADD COLUMN detail_json TEXT;
CREATE UNIQUE INDEX plan_cards_signal ON plan_cards (signal_id) WHERE signal_id IS NOT NULL AND drafted_by = 'rule';
CREATE INDEX plan_cards_pending ON plan_cards (status, expires_at);
