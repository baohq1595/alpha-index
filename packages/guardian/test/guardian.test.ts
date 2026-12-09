import { describe, expect, it } from 'vitest';
import { D, ManualClock, type Decimal, type InstrumentId, type OutboundMessage, type StructureEvent } from '@alpha/core';
import { GuardianRepo, MarketRepo, openDb } from '@alpha/db';
import { BrokerStore, PaperExecution, TradeBroker } from '@alpha/broker';
import { book, capabilities, FakeVenueData, instrument, T0, tradingRepo, VENUE } from '@alpha/broker/testing';
import { Guardian } from '../src/index.ts';

const H = 3_600_000;
const DAY = 24 * H;
const AV = '1.0.0';
const inst = { ...instrument(), onboardAt: T0 - 400 * DAY };
const I = inst.id as InstrumentId;

async function setup(o: { notify?: (m: OutboundMessage) => Promise<unknown>; stopsOnVenue?: boolean } = {}) {
  const clock = new ManualClock(T0);
  const trading = tradingRepo();
  const market = new MarketRepo(openDb(':memory:', 'market'));
  market.upsertVenue(VENUE, 'test', {}, 0);
  market.upsertInstruments([inst], 0);
  market.putAnalysisVersion(AV, {}, {}, 0);
  const data = new FakeVenueData([inst]);
  data.set(book(I, [['99.9', '1'], ['99.8', '1']], [['100.1', '0.3'], ['100.2', '1']]));
  const paper = new PaperExecution({ venue: VENUE, capabilities: capabilities(), instruments: [inst], fees: trading, clock, books: data });
  const store = new BrokerStore(trading.db);
  const broker = new TradeBroker({ mode: 'paper', execution: paper, store, clock, instruments: [inst], sleep: async (ms) => clock.advance(ms) });
  // long 0.5 @ 100.14 (VWAP), stop 95, target 110: initial risk 5.14
  const tradeId = await broker.openTrade({
    symbol: 'BTCUSDT', venue: VENUE, side: 'long', entryPrice: D('100'), stopPrice: D('95'), targetPrices: [D('110')],
    qty: D('0.5'), riskAmount: D('2.5'), entryType: 'market', midAtDecision: D('100'), leverage: 2,
  });
  const sent: OutboundMessage[] = [];
  let mark: { price: Decimal; ts: number } | undefined = { price: D('100'), ts: clock.now() };
  let stale: string[] = [];
  const events = new GuardianRepo(trading.db);
  const g = new Guardian({
    market, trading, events, store, broker, families: [], clock, analysisVersion: AV,
    mark: () => mark, staleFeeds: () => stale, notify: o.notify ?? (async (m) => void sent.push(m)),
    ...(o.stopsOnVenue === undefined ? {} : { stopsOnVenue: o.stopsOnVenue }),
  });
  const ev = (tf: StructureEvent['tf'], kind: StructureEvent['kind'], id: string, price = '100'): StructureEvent =>
    ({ id, instrument: I, tf, kind, drawnAt: clock.now() - 1, finalAt: clock.now() - 1, price: D(price) });
  return {
    clock, trading, market, store, broker, paper, g, events, sent, tradeId, ev,
    setMark: (p: string) => void (mark = { price: D(p), ts: clock.now() }), setStale: (s: string[]) => void (stale = s),
    later: (ms = 10 * 60_000) => clock.advance(ms),
  };
}

const kinds = (r: { fired: Array<{ kind: string }> }) => r.fired.map((f) => f.kind).sort();

describe('Guardian: each event kind fires on a fixture, once', () => {
  it('quiet when nothing changed', async () => {
    const s = await setup();
    s.later();
    expect((await s.g.tick()).fired).toEqual([]);
    expect(s.sent).toEqual([]);
  });

  it('stop_near: within 0.25 R of the stop, once per stop price', async () => {
    const s = await setup();
    s.later();
    s.setMark('96.5'); // room 1.5 > 0.25 × 5.14
    expect((await s.g.tick()).fired).toEqual([]);
    s.setMark('96'); // room 1.0 ≤ 1.285
    const r = await s.g.tick();
    expect(kinds(r)).toEqual(['stop_near']);
    expect(r.fired[0]!.detail).toMatchObject({ stop: '95', mark: '96' });
    expect(s.sent[0]).toMatchObject({ severity: 'high', audience: 'owner' });
    expect(s.sent[0]!.html).toMatch(/0\.19 R from the stop 95/);
    s.later();
    expect((await s.g.tick()).fired).toEqual([]); // fired once
    // a moved stop is a new stop: it can fire again
    await s.broker.moveStop(s.tradeId, D('95.5'));
    s.setMark('96.2');
    expect(kinds(await s.g.tick())).toEqual(['stop_near']);
  });

  it('R5: a guardian watches only its broker\'s venue (two desks share one store)', async () => {
    const s = await setup();
    s.later();
    s.setMark('110');
    // the trade as if another venue's desk had opened it (full id kept, so its mark still resolves)
    s.store.db.prepare("UPDATE trades SET venue='hyperliquid', symbol=? WHERE id=?").run(I, s.tradeId);
    expect((await s.g.tick()).fired).toEqual([]);
    s.store.db.prepare('UPDATE trades SET venue=?, symbol=? WHERE id=?').run(VENUE, 'BTCUSDT', s.tradeId);
    expect(kinds(await s.g.tick())).toEqual(['target_touched']);
  });

  it('target_touched when the mark reaches a target', async () => {
    const s = await setup();
    s.later();
    s.setMark('110');
    const r = await s.g.tick();
    expect(kinds(r)).toEqual(['target_touched']);
    expect(r.fired[0]!.text).toMatch(/TP1 110 touched/);
  });

  it('invalidation from structure_events: a break against the trade is a hit; a sweep or a lower-timeframe break is a warning', async () => {
    const s = await setup();
    s.later(2 * H);
    s.market.appendEvents([s.ev('1h', 'bos_down', 'E1', '98.5'), s.ev('1h', 'sweep_high', 'E2', '101'), s.ev('15m', 'choch_down', 'E3', '99'), s.ev('1h', 'bos_up', 'E4')], AV);
    // an event finalised in the future is not known yet; one drawn before the entry is old news
    s.market.appendEvents([{ ...s.ev('4h', 'choch_down', 'E5'), finalAt: s.clock.now() + H }, { ...s.ev('1d', 'bos_down', 'E6'), drawnAt: T0 - DAY }], AV);
    const r = await s.g.tick();
    expect(r.fired.map((f) => [f.kind, f.key]).sort()).toEqual([['invalidation_hit', 'E1'], ['invalidation_near', 'E2'], ['invalidation_near', 'E3']]);
    expect(r.fired.find((f) => f.key === 'E1')!.text).toBe('Invalidation: 1h structure broke down at 98.5 [E1].');
  });

  it('funding: a flip to paying and an extreme settlement against the trade', async () => {
    const s = await setup();
    s.market.insertFunding([{ instrument: I, fundingTime: T0 - 4 * H, rate: D('-0.0001'), intervalH: 8 }, { instrument: I, fundingTime: T0 + 4 * H, rate: D('0.0015'), intervalH: 8 }], T0);
    s.later(5 * H);
    const r = await s.g.tick();
    expect(kinds(r)).toEqual(['funding_extreme', 'funding_flip']);
    expect(r.fired.find((f) => f.kind === 'funding_flip')!.text).toBe('Funding flipped to 0.150%: the trade now pays it.');
  });

  it('vol_anomaly from the stored 1h frame: volume ≥ 3× and a move ≥ 2 ATR', async () => {
    const s = await setup();
    s.later(2 * H);
    const closeTime = T0 + H + H - 1;
    s.market.putFrame({ instrument: I, tf: '1h', closeTime: closeTime - H, version: AV, values: { volXAvg: 4, chgPct: 1, atrPct: 1 }, structure: 'up', warm: true }, closeTime);
    expect((await s.g.tick()).fired).toEqual([]); // 1% move on 1% ATR: not 2 ATR
    s.market.putFrame({ instrument: I, tf: '1h', closeTime, version: AV, values: { volXAvg: 4, chgPct: -2.6, atrPct: 1.2 }, structure: 'down', warm: true }, closeTime);
    s.later(H);
    const r = await s.g.tick();
    expect(kinds(r)).toEqual(['vol_anomaly']);
    expect(r.fired[0]!.text).toBe('1h bar moved -2.60% on 4.0× its usual volume (2.2× ATR).');
  });

  it('delist_notice closes the trade at market before any alert goes out (protective actions never wait)', async () => {
    let stateAtAlert = '';
    const s = await setup({ notify: async () => { stateAtAlert = s.store.trade(s.tradeId)!.state; return new Promise(() => {}); } });
    s.later();
    s.market.addListing(I, 'delist_notice', T0 + 3 * DAY, 'test', s.clock.now() - 1);
    const pending = s.g.tick(); // the notifier never answers
    await new Promise((res) => setTimeout(res, 20));
    expect(stateAtAlert).toBe('closed');
    expect(s.store.trade(s.tradeId)).toMatchObject({ state: 'closed', exitReason: 'delisting' });
    expect(s.events.events(s.tradeId).map((e) => [e.kind, e.notified])).toEqual([['delist_notice', true]]);
    void pending;
  });

  it('unlock_near: a team unlock of 2% in 3 days on a long', async () => {
    const s = await setup();
    s.market.insertUnlocks([{ canonical: 'BTC', unlockAt: T0 + 3 * DAY, pctSupply: 2, kind: 'team', source: 't' }, { canonical: 'BTC', unlockAt: T0 + 2 * DAY, pctSupply: 5, kind: 'other', source: 't' }], 0);
    s.later();
    expect(kinds(await s.g.tick())).toEqual(['unlock_near']);
  });

  it('risk_state: a trading-state change after the entry', async () => {
    const s = await setup();
    s.later();
    s.trading.setTradingState('REDUCING', 'weekly stop', 'risk', s.clock.now());
    const r = await s.g.tick();
    expect(kinds(r)).toEqual(['risk_state']);
    expect(r.fired[0]!.text).toBe('Trading state ACTIVE → REDUCING (weekly stop).');
  });

  it('stale_feed: once per staleness episode', async () => {
    const s = await setup();
    s.later();
    s.setStale(['mark']);
    expect(kinds(await s.g.tick())).toEqual(['stale_feed']);
    s.later(60_000);
    expect((await s.g.tick()).fired).toEqual([]);
  });

  it('stale_feed on the paper venue says the stop waits for fresh data', async () => {
    const live = await setup();
    live.later();
    live.setStale(['mark']);
    expect((await live.g.tick()).fired[0]!.text).toContain("The stop still works on the venue's side");
    const paper = await setup({ stopsOnVenue: false });
    paper.later();
    paper.setStale(['mark']);
    expect((await paper.g.tick()).fired[0]!.text).toBe('Stale data: mark. The paper stop is checked only on fresh prices, so it waits for the data; new entries on this coin are blocked.');
  });
});

describe('Guardian: the trade hypothesis', () => {
  it('an owner trade (event setup) that gave back its gain: one hypothesis-broken alert past the cooldown; the web reads the same thesis', async () => {
    const s = await setup();
    const tr = s.store.trade(s.tradeId)!;
    // 1h bars: flat at 100 before the entry, up to 108 (1 R = risk 2.5 / qty 0.5 = 5 per unit, so best +1.6 R), then a slide to 100.6
    const first = Math.floor(tr.openedAt! / H) * H - 100 * H;
    const closes = [...Array.from({ length: 100 }, () => 100), 102, 104, 106, 108, ...Array.from({ length: 40 }, (_, k) => 107.5 - k * 0.17)];
    s.market.insertCandles(closes.map((c, k) => ({
      instrument: I, tf: '1h', openTime: first + k * H, closeTime: first + (k + 1) * H - 1,
      open: D(c), high: D(c), low: D(c), close: D(c), volume: D(1), quoteVolume: D(c), trades: 1, takerBuyBase: D(0.5),
    }) as never), 0);
    s.clock.set(first + closes.length * H + 60_000);
    s.setMark('100.6');
    // another alert just went out for the symbol: the hypothesis alert still goes (always-alert)
    s.trading.setTradingState('REDUCING', 'test', 'risk', s.clock.now() - 1);
    const r = await s.g.tick();
    const hit = r.fired.find((x) => x.key === 'thesis:gave_back')!;
    expect(hit.kind).toBe('invalidation_hit');
    expect(hit.text).toMatch(/^<b>Hypothesis broken: consider closing\.<\/b> best \+1\.\dR, closed at \+0\.\dR\. Rule: gives back 60% of a \+1R gain/);
    expect(r.fired.some((x) => x.kind === 'risk_state')).toBe(true);
    const th = s.g.thesis(tr, s.clock.now())!;
    expect(th.template).toBe('setup:event');
    expect(th.status).toBe('invalidated');
    expect(th.action).toBe('close');
    expect(th.working.reachedAt).not.toBeNull();
    s.later(60 * 60_000);
    expect((await s.g.tick()).fired).toEqual([]);
  });
});

describe('Guardian cooldowns', () => {
  it('one alert per symbol per 30 minutes, except stop and invalidation events', async () => {
    const s = await setup();
    s.later();
    s.trading.setTradingState('REDUCING', 'test', 'risk', s.clock.now());
    expect((await s.g.tick()).alerts).toBe(1);
    // 10 min later: a funding extreme is recorded but held back; a stop_near in the same tick still goes out
    s.later();
    s.market.insertFunding([{ instrument: I, fundingTime: s.clock.now() - 1, rate: D('0.002'), intervalH: 8 }], s.clock.now());
    s.setMark('96');
    const r = await s.g.tick();
    expect(kinds(r)).toEqual(['funding_extreme', 'stop_near']);
    expect(r).toMatchObject({ alerts: 1, heldByCooldown: 1 });
    expect(s.sent.at(-1)!.html).toMatch(/from the stop/);
    expect(s.sent.at(-1)!.html).not.toMatch(/Funding/);
    expect(Object.fromEntries(s.events.events(s.tradeId).map((e) => [e.kind, e.notified]))).toEqual({ risk_state: true, funding_extreme: false, stop_near: true });
    // after the window a new non-urgent event alerts again
    s.later(31 * 60_000);
    s.trading.setTradingState('ACTIVE', 'resume', 'owner', s.clock.now());
    expect((await s.g.tick()).alerts).toBe(1);
  });
});
