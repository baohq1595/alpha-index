import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { D, type Candle, type Instrument } from '@alpha/core';
import { DEFAULT_FEES, loadMigrations, MarketRepo, openDb, schemaVersion, TradingRepo } from '../src/index.ts';

const inst: Instrument = {
  id: 'v1:BTCUSDT', venue: 'v1', venueSymbol: 'BTCUSDT', market: 'perp', canonical: 'BTC', base: 'BTC', quote: 'USDT', settle: 'USDT',
  status: 'trading', tickSize: D('0.1'), stepSize: D('0.001'), minNotional: D('100'), maxLeverage: 125,
};
const bar = (openTime: number, close: string): Candle => ({
  instrument: inst.id, tf: '1h', openTime, closeTime: openTime + 3_600_000 - 1,
  open: D('100'), high: D('110'), low: D('90'), close: D(close), volume: D('1'), quoteVolume: D('100'),
});

function market() {
  const db = openDb(':memory:', 'market');
  const repo = new MarketRepo(db);
  repo.upsertVenue('v1', 'test', {}, 0);
  repo.upsertInstruments([inst], 0);
  return repo;
}

describe('migrations', () => {
  it('apply on empty files and set user_version', () => {
    const dir = mkdtempSync(join(tmpdir(), 'alpha-db-'));
    const m = openDb(join(dir, 'market.db'), 'market');
    expect(schemaVersion(m)).toBe(loadMigrations('market').at(-1)!.version);
    const t = openDb(join(dir, 'paper.db'), 'trading');
    expect(schemaVersion(t)).toBe(loadMigrations('trading').at(-1)!.version);
    expect((m.prepare('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode).toBe('wal');
    m.close();
    t.close();
  });
  it('apply 0002 on a copy of the 0001 schema', () => {
    const dir = mkdtempSync(join(tmpdir(), 'alpha-db-'));
    const path = join(dir, 'market.db');
    const all = loadMigrations('market');
    openDb(path, 'market', all.slice(0, 1)).close();
    const db = openDb(path, 'market', all);
    expect(schemaVersion(db)).toBe(all.at(-1)!.version);
    db.close();
  });
  it('apply market 0003 on a copy of the 0002 schema, collapsing duplicate unlock rows', () => {
    const dir = mkdtempSync(join(tmpdir(), 'alpha-db-'));
    const path = join(dir, 'market.db');
    const all = loadMigrations('market');
    const old = openDb(path, 'market', all.slice(0, 2));
    const ins = old.prepare("INSERT INTO unlocks (canonical, unlock_at, pct_supply, kind, source, ingested_at) VALUES ('ARB', 100, 2.5, 'team', 'csv', ?)");
    ins.run(1);
    ins.run(2);
    old.close();
    const db = openDb(path, 'market', all);
    expect(schemaVersion(db)).toBe(all.at(-1)!.version);
    expect(db.prepare('SELECT count(*) n, min(ingested_at) first FROM unlocks').get()).toEqual({ n: 1, first: 1 });
    db.close();
  });
  it('apply trading 0002 on a copy of the 0001 schema', () => {
    const dir = mkdtempSync(join(tmpdir(), 'alpha-db-'));
    const path = join(dir, 'paper.db');
    const all = loadMigrations('trading');
    openDb(path, 'trading', all.slice(0, 1)).close();
    const db = openDb(path, 'trading', all);
    expect(schemaVersion(db)).toBe(all.at(-1)!.version);
    const cols = (t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as Array<{ name: string }>).map((c) => c.name);
    expect(cols('family_versions')).toContain('analysis_version');
    expect(cols('signals')).toContain('tf');
    db.close();
  });
  it('apply trading 0003 on a copy of the 0002 schema, keeping existing cards', () => {
    const dir = mkdtempSync(join(tmpdir(), 'alpha-db-'));
    const path = join(dir, 'paper.db');
    const all = loadMigrations('trading');
    const old = openDb(path, 'trading', all.slice(0, 2));
    old.prepare(`INSERT INTO plan_cards (id, symbol, venue, side, entry_ref, stop_ref, target_refs_json, entry_price, stop_price, target_prices_json,
      verdict, drafted_by, snapshot_hash, risk_config_version, created_at, expires_at) VALUES ('c1','v1:BTCUSDT','v1','long','px','px','[]','100','95','[]','ok','owner','h',1,0,1)`).run();
    old.close();
    const db = openDb(path, 'trading', all);
    expect(schemaVersion(db)).toBe(all.at(-1)!.version);
    expect(db.prepare("SELECT status, nonce FROM plan_cards WHERE id='c1'").get()).toEqual({ status: 'pending', nonce: null });
    db.close();
  });
  it('apply trading 0004 on a copy of the 0003 schema: family_stats gains detail_json', () => {
    const dir = mkdtempSync(join(tmpdir(), 'alpha-db-'));
    const path = join(dir, 'paper.db');
    const all = loadMigrations('trading');
    openDb(path, 'trading', all.slice(0, 3)).close();
    const db = openDb(path, 'trading', all);
    expect(schemaVersion(db)).toBe(all.at(-1)!.version);
    expect((db.prepare('PRAGMA table_info(family_stats)').all() as Array<{ name: string }>).map((c) => c.name)).toContain('detail_json');
    db.close();
  });
  it('apply trading 0006 on a copy of the 0005 schema: family_stats rows keep their numbers under venue *', () => {
    const dir = mkdtempSync(join(tmpdir(), 'alpha-db-'));
    const path = join(dir, 'paper.db');
    const all = loadMigrations('trading');
    const old = openDb(path, 'trading', all.slice(0, 5));
    old.prepare("INSERT INTO families (id, description) VALUES ('f', 'test')").run();
    old.prepare("INSERT INTO family_versions (id, family_id, params_json, universe, status, created_at, status_changed_at) VALUES ('f@1.0.0','f','{}','perp_core','paper',0,0)").run();
    old.prepare("INSERT INTO family_stats (family_version_id, as_of_day, n, mean_r, gate_pass, detail_json) VALUES ('f@1.0.0', 86400000, 12, 0.3, 0, '{}')").run();
    old.close();
    const db = openDb(path, 'trading', all);
    expect(schemaVersion(db)).toBe(all.at(-1)!.version);
    expect(db.prepare('SELECT family_version_id, venue, as_of_day, n, mean_r FROM family_stats').all()).toEqual([{ family_version_id: 'f@1.0.0', venue: '*', as_of_day: 86400000, n: 12, mean_r: 0.3 }]);
    // a venue row for the same day is a separate row
    db.prepare("INSERT INTO family_stats (family_version_id, venue, as_of_day, n, gate_pass) VALUES ('f@1.0.0', 'hyperliquid', 86400000, 4, 0)").run();
    expect((db.prepare('SELECT COUNT(*) AS n FROM family_stats').get() as { n: number }).n).toBe(2);
    db.close();
  });
  it('apply trading 0005 on a copy of the 0004 schema: the LLM output tables exist and keep their checks', () => {
    const dir = mkdtempSync(join(tmpdir(), 'alpha-db-'));
    const path = join(dir, 'paper.db');
    const all = loadMigrations('trading');
    openDb(path, 'trading', all.slice(0, 4)).close();
    const db = openDb(path, 'trading', all);
    expect(schemaVersion(db)).toBe(all.at(-1)!.version);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((r) => r.name);
    expect(tables).toEqual(expect.arrayContaining(['llm_memo', 'briefs', 'audits', 'chat_messages']));
    expect(() => db.prepare("INSERT INTO briefs (id, slot, t, render_version, text, source, created_at) VALUES ('b1', 'noon', 0, 7, 'x', 'llm', 0)").run()).toThrow(/CHECK/);
    expect(() => db.prepare("INSERT INTO llm_memo (memo_key, feature, llm_call_id, output_json, created_at) VALUES ('k', 'guardian', 'no-such-call', '{}', 0)").run()).toThrow(/FOREIGN KEY/);
    db.close();
  });
  it('apply trading 0008 on a copy of the 0007 schema: trade levels filled from the trade.open audit row', () => {
    const dir = mkdtempSync(join(tmpdir(), 'alpha-db-'));
    const path = join(dir, 'paper.db');
    const all = loadMigrations('trading');
    const old = openDb(path, 'trading', all.slice(0, 7));
    const trade = old.prepare("INSERT INTO trades (id, symbol, venue, side, state, risk_amount) VALUES (?, 'BTCUSDT', 'v1', 'long', 'open', '2.5')");
    trade.run('trd-a');
    trade.run('trd-b'); // no audit row: stays NULL
    const audit = old.prepare("INSERT INTO audit_log (actor, action, detail_json, ts) VALUES ('broker', ?, ?, 0)");
    audit.run('trade.open', JSON.stringify({ tradeId: 'trd-a', mode: 'paper', card: { stopPrice: '95', targetPrices: ['110', '120.5'] } }));
    audit.run('stop.move', JSON.stringify({ tradeId: 'trd-a', from: '95', to: '97' }));
    old.close();
    const db = openDb(path, 'trading', all);
    expect(schemaVersion(db)).toBe(all.at(-1)!.version);
    expect(db.prepare('SELECT id, initial_stop, stop_price, target_prices_json FROM trades ORDER BY id').all()).toEqual([
      { id: 'trd-a', initial_stop: '95', stop_price: '95', target_prices_json: '["110","120.5"]' },
      { id: 'trd-b', initial_stop: null, stop_price: null, target_prices_json: null },
    ]);
    db.close();
  });
  it('newer-DB guard refuses to start', () => {
    const dir = mkdtempSync(join(tmpdir(), 'alpha-db-'));
    const path = join(dir, 'market.db');
    openDb(path, 'market').close();
    expect(() => openDb(path, 'market', loadMigrations('market').slice(0, 1))).toThrow(/DB_NEWER_THAN_CODE/);
  });
});

describe('market repo', () => {
  it('candles are append-only and point-in-time', () => {
    const r = market();
    expect(r.insertCandles([bar(0, '105'), bar(3_600_000, '106')], 1000)).toBe(2);
    expect(r.insertCandles([bar(0, '105')], 2000)).toBe(0); // identical: skipped
    expect(r.insertCandles([bar(0, '104')], 3000)).toBe(1); // correction appended
    expect(r.candles(inst.id, '1h', 0, 1e13)[0]!.close.toString()).toBe('104');
    expect(r.candles(inst.id, '1h', 0, 1e13, 2500)[0]!.close.toString()).toBe('105');
    const last = r.lastCandles(inst.id, '1h', 1, 3_600_000 - 1);
    expect(last).toHaveLength(1);
    expect(last[0]!.openTime).toBe(0);
  });
  it('stores the trade count with a bar; an old row without it reads back without trades', () => {
    const r = market();
    r.insertCandles([{ ...bar(0, '105'), trades: 1234 }, bar(3_600_000, '106')], 1000);
    const cs = r.candles(inst.id, '1h', 0, 1e13);
    expect(cs[0]!.trades).toBe(1234);
    expect(cs[1]!).not.toHaveProperty('trades');
  });
  it('lastCandles finds the last bars across a gap longer than its recent window, and keeps the latest correction', () => {
    const r = market();
    const H = 3_600_000;
    r.insertCandles([bar(0, '100'), bar(H, '101'), bar(2 * H, '102')], 1000);
    r.insertCandles([bar(2 * H, '103')], 2000); // a correction of the third bar
    r.insertCandles([bar(30 * 24 * H, '110')], 1000); // trading resumes 30 days later
    const t = 10 * 24 * H; // in the gap: nothing in the last two days
    expect(r.lastCandles(inst.id, '1h', 2, t).map((c) => c.close.toString())).toEqual(['101', '103']);
    expect(r.lastCandles(inst.id, '1h', 2, t, 1500).map((c) => c.close.toString())).toEqual(['101', '102']); // as of before the correction
    expect(r.lastCandles(inst.id, '1h', 3, 31 * 24 * H).map((c) => c.close.toString())).toEqual(['101', '103', '110']);
    expect(r.lastCandles(inst.id, '1h', 1, 31 * 24 * H).map((c) => c.close.toString())).toEqual(['110']);
    expect(r.instrument(inst.id)?.tickSize.toString()).toBe(inst.tickSize.toString());
    expect(r.instrument('binance-usdm:NOPEUSDT' as typeof inst.id)).toBeUndefined();
  });
  it('universe membership is point-in-time and keeps leavers', () => {
    const r = market();
    r.setUniverse('perp_core@v1', [inst.id], 100);
    r.setUniverse('perp_core@v1', [], 200);
    expect(r.universeAt('perp_core@v1', 150)).toEqual([inst.id]);
    expect(r.universeAt('perp_core@v1', 250)).toEqual([]);
  });
  it('backfill helpers: candle count, last traded close, last funding time, universe history and reset, frame close times', () => {
    const r = market();
    const H = 3_600_000;
    r.insertCandles([bar(0, '100'), bar(H, '101'), { ...bar(2 * H, '101'), volume: D('0'), quoteVolume: D('0') }], 1000);
    r.insertCandles([bar(H, '102')], 2000); // a correction counts once
    expect(r.countCandles(inst.id, '1h', 0, 2 * H)).toBe(3);
    expect(r.countCandles(inst.id, '1h', H, H)).toBe(1);
    expect(r.lastTradedClose(inst.id)).toBe(2 * H - 1); // the zero-volume bar after it is not traded
    expect(r.lastTradedClose('v1:NOPEUSDT' as typeof inst.id)).toBeNull();
    expect(r.lastFundingTime(inst.id)).toBeNull();
    r.insertFunding([{ instrument: inst.id, fundingTime: 8 * H, rate: D('0.0001'), intervalH: 8 }, { instrument: inst.id, fundingTime: 16 * H, rate: D('0.0001'), intervalH: 8 }], 0);
    expect(r.lastFundingTime(inst.id)).toBe(16 * H);
    const other = { ...inst, id: 'v1:ETHUSDT' as typeof inst.id, venueSymbol: 'ETHUSDT', canonical: 'ETH', base: 'ETH' };
    r.upsertInstruments([other], 0);
    r.setUniverse('u', [inst.id], 100);
    r.setUniverse('u', [inst.id, other.id], 200);
    r.setUniverse('u', [other.id], 300);
    expect(r.universeHistory('u')).toEqual([{ instrument: inst.id, firstFrom: 100 }, { instrument: other.id, firstFrom: 200 }]);
    r.resetUniverseFrom('u', 200); // ETH's row starts at 200 and goes; BTC's closed at 300 reopens
    expect(r.universeHistory('u')).toEqual([{ instrument: inst.id, firstFrom: 100 }]);
    expect(r.universeAt('u', 1_000)).toEqual([inst.id]);
    r.putAnalysisVersion('analysis@1.0.0', {}, {}, 0);
    for (const closeTime of [10, 20, 30]) r.putFrame({ instrument: inst.id, tf: '1h', closeTime, version: 'analysis@1.0.0', values: {}, structure: 'up', warm: true }, 0);
    expect(r.frameCloseTimes(inst.id, '1h', 'analysis@1.0.0', 20)).toEqual([20, 30]);
  });
  it('structure events: append-only, read by finalAt', () => {
    const r = market();
    r.putAnalysisVersion('analysis@1.0.0', {}, {}, 0);
    const e = { id: 'Eabc', instrument: inst.id, tf: '1h' as const, kind: 'swing_high' as const, drawnAt: 100, finalAt: 400, price: D('110') };
    expect(r.appendEvents([e], 'analysis@1.0.0')).toBe(1);
    expect(r.appendEvents([{ ...e, finalAt: 900 }], 'analysis@1.0.0')).toBe(0); // keeps the first finalAt
    expect(r.eventsAsOf(inst.id, '1h', 'analysis@1.0.0', 399)).toHaveLength(0);
    expect(r.eventsAsOf(inst.id, '1h', 'analysis@1.0.0', 400)[0]!.finalAt).toBe(400);
  });
  it('context blocks: idempotent writes, first-seen value kept, point-in-time by ingested_at, stale past max age (WP-39)', () => {
    const r = market();
    const b = { source: 'src-a', block: 'sentiment' as const, canonical: '*', asOf: 1_000, payload: { label: 'fear', fearGreed: 30 } };
    expect(r.insertContextBlock(b, 5_000)).toBe('new');
    expect(r.insertContextBlock({ ...b, payload: { fearGreed: 30, label: 'fear' } }, 6_000)).toBe('same'); // key order does not matter
    expect(r.insertContextBlock({ ...b, payload: { fearGreed: 31, label: 'fear' } }, 7_000)).toBe('revised');
    expect(r.db.prepare('SELECT count(*) n FROM context_blocks').get()).toEqual({ n: 1 });
    expect(r.contextBlockAt('src-a', 'sentiment', '*', 4_999, 1e9)).toBeUndefined(); // fetched after t: invisible
    expect(r.contextBlockAt('src-a', 'sentiment', '*', 5_000, 1e9)).toEqual({ fearGreed: 30, label: 'fear', asOf: 1_000, src: 'src-a', stale: false });
    r.insertContextBlock({ ...b, asOf: 90_000, payload: { fearGreed: 50, label: 'neutral' } }, 95_000);
    expect(r.contextBlockAt('src-a', 'sentiment', '*', 94_999, 1e9)?.fearGreed).toBe(30); // the newer block is not known yet
    expect(r.contextBlockAt('src-a', 'sentiment', '*', 95_000, 1e9)?.fearGreed).toBe(50);
    expect(r.contextBlockAt('src-a', 'sentiment', '*', 95_000, 5_000)?.stale).toBe(false);
    expect(r.contextBlockAt('src-a', 'sentiment', '*', 95_001, 5_000)?.stale).toBe(true);
    expect(r.contextBlockAt('src-b', 'sentiment', '*', 95_000, 1e9)).toBeUndefined(); // per source
    expect(r.contextBlockAt('src-a', 'sentiment', 'BTC', 95_000, 1e9)).toBeUndefined(); // per canonical
  });
  it('frames detect non-determinism', () => {
    const r = market();
    r.putAnalysisVersion('analysis@1.0.0', {}, {}, 0);
    const f = { instrument: inst.id, tf: '1h' as const, closeTime: 10, version: 'analysis@1.0.0', values: { b: 1, a: 2 }, structure: 'up' as const, warm: true };
    const h1 = r.putFrame(f, 0);
    expect(r.putFrame({ ...f, values: { a: 2, b: 1 } }, 0)).toEqual({ hash: h1.hash, mismatch: false });
    expect(r.putFrame({ ...f, values: { a: 3, b: 1 } }, 0).mismatch).toBe(true);
  });
});

describe('trading repo', () => {
  it('seeds fees and risk config; logs state changes', () => {
    const t = new TradingRepo(openDb(':memory:', 'trading'));
    t.seedDefaults(0);
    t.seedDefaults(0);
    expect(t.feeRate(DEFAULT_FEES[1]!.venue, 'taker', 1)?.rate.toString()).toBe('0.0005');
    expect(t.riskConfig().version).toBe(1);
    expect(t.tradingState()).toBe('ACTIVE');
    t.setTradingState('HALTED', 'panic', 'owner', 5);
    expect(t.tradingState()).toBe('HALTED');
  });
  it('seeds LLM prices once and reads the row in force at t', () => {
    const t = new TradingRepo(openDb(':memory:', 'trading'));
    t.seedDefaults(0);
    t.seedDefaults(0);
    expect((t.db.prepare('SELECT COUNT(*) AS n FROM llm_prices').get() as { n: number }).n).toBe(5);
    expect(t.llmPrice('gemini', 'gemini-3.1-flash-lite', Date.UTC(2026, 11, 5))).toEqual({ input: 0.25, cached: 0.025, output: 1.5 });
    expect(t.llmPrice('gemini', 'gemini-3.8-flash', Date.UTC(2026, 11, 31, 23, 59))?.input).toBe(0.75);
    expect(t.llmPrice('gemini', 'gemini-3.8-flash', Date.UTC(2027, 0, 1))?.input).toBe(1.5);
    expect(t.llmPrice('gemini', 'no-such-model', 0)).toBeUndefined();
  });
});
