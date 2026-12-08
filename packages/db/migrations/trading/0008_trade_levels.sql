-- trading.db 0008_trade_levels (open item 6): the trade's stop and target levels on the trade row, so the broker no
-- longer reads them back from the trade.open audit row.
-- initial_stop: the card's stop when the trade opened (never changes); stop_price: the stop of record, moved by a stop
-- move once the venue confirms it; target_prices_json: the card's targets as a JSON array of decimal strings.
-- Trades opened before this migration are filled from their trade.open audit row, stop_price included (the broker read
-- the card's stop before too; stop moves already sit in the stop orders, which the broker reads first). A row the audit
-- cannot fill stays NULL, and the broker falls back to the audit row at read time.
ALTER TABLE trades ADD COLUMN initial_stop TEXT;
ALTER TABLE trades ADD COLUMN stop_price TEXT;
ALTER TABLE trades ADD COLUMN target_prices_json TEXT;

UPDATE trades SET
  initial_stop = (SELECT json_extract(a.detail_json, '$.card.stopPrice') FROM audit_log a
    WHERE a.action = 'trade.open' AND json_extract(a.detail_json, '$.tradeId') = trades.id ORDER BY a.id DESC LIMIT 1),
  target_prices_json = (SELECT json_extract(a.detail_json, '$.card.targetPrices') FROM audit_log a
    WHERE a.action = 'trade.open' AND json_extract(a.detail_json, '$.tradeId') = trades.id ORDER BY a.id DESC LIMIT 1);
UPDATE trades SET stop_price = initial_stop;
