import { describe, expect, it } from 'vitest';
import { createLogger, D, loadConfig, ManualClock, type Decimal, type Instrument, type InstrumentId } from '@alpha/core';
import { CardRepo, MarketRepo, openDb, SignalRepo, TradingRepo } from '@alpha/db';
import { BrokerStore, PaperExecution, Reconciler, TradeBroker } from '@alpha/broker';
import { accountNumbers, PlanDesk, type ContextSources, type Ticket } from '@alpha/plan';
import { deskVenues, paperCapabilities, syncDeskInstruments, type VenueKind } from '../src/desks.ts';
import { spotLiveExecution } from '../src/live-desk.ts';
import { FakeSpot } from '../../../adapters/venue-binance/test/fake-spot.ts';

/**
 * Open item 26: a desk per execution venue, spot included. The server builds each desk from `deskVenues` and
 * `paperCapabilities`; these tests build the same pieces (paper venue, broker, plan desk) over one trading DB and
 * check what the spot desk must do: long only, spot fees from fee_schedule, no funding, stops on the last price,
 * and heat and loss limits that count every desk. The live spot desk runs on the fake spot exchange.
 */
const T0 = Date.UTC(2026, 11, 8);
const OLD = Date.UTC(2019, 0, 1);
const PERP: Instrument = {
  id: 'binance-usdm:BTCUSDT' as InstrumentId, venue: 'binance-usdm', venueSymbol: 'BTCUSDT', market: 'perp', canonical: 'BTC', base: 'BTC', quote: 'USDT',
  settle: 'USDT', status: 'trading', tickSize: D('0.1'), stepSize: D('0.001'), minNotional: D('5'), maxLeverage: 125, onboardAt: OLD,
};
const SPOT: Instrument = {
  ...PERP, id: 'binance-spot:ETHUSDT' as InstrumentId, venue: 'binance-spot', venueSymbol: 'ETHUSDT', market: 'spot', canonical: 'ETH', base: 'ETH',
  tickSize: D('0.01'), stepSize: D('0.0001'), maxLeverage: 1,
};
const silent = createLogger({ level: 'silent' });

function world() {
  const clock = new ManualClock(T0);
  const market = new MarketRepo(openDb(':memory:', 'market'));
  for (const i of [PERP, SPOT]) market.upsertVenue(i.venue, 'test', {}, 0);
  market.upsertInstruments([PERP, SPOT], 0);
  const db = openDb(':memory:', 'trading');
  const trading = new TradingRepo(db);
  trading.seedDefaults(0); // binance-usdm and binance-spot fee rows
  const signals = new SignalRepo(db);
  const cards = new CardRepo(db);
  const store = new BrokerStore(db);
  const marks = new Map<InstrumentId, { price: Decimal; ts: number }>();
  const sources: ContextSources = { market, trading, store, mark: (i) => marks.get(i), staleFeeds: () => [] };
  const desk = (inst: Instrument, kind: VenueKind) => {
    const books = { book: async (i: InstrumentId) => { const p = marks.get(i)!.price; return { instrument: i, ts: clock.now(), bids: [[p.mul('0.9999'), D(1000)] as const], asks: [[p.mul('1.0001'), D(1000)] as const] }; } };
    const paper = new PaperExecution({ venue: inst.venue, capabilities: paperCapabilities(kind), instruments: [inst], fees: trading, clock, books });
    const broker = new TradeBroker({ mode: 'paper', execution: paper, store, clock, instruments: [inst], sleep: async (ms) => clock.advance(ms), referencePrice: async (i) => marks.get(i)!.price });
    const plan = new PlanDesk({ sources, cards, signals, families: [], broker, clock });
    return { paper, broker, plan };
  };
  const at = async (inst: Instrument, px: string) => {
    const p = D(px);
    marks.set(inst.id, { price: p, ts: clock.now() });
    market.insertDepthSample(inst.id, clock.now(), p.toFixed(), 2, '50000000', '90000000');
  };
  return { clock, market, trading, store, sources, perp: desk(PERP, 'usdm'), spot: desk(SPOT, 'spot'), at };
}

const ticket = (side: 'long' | 'short', stop: string, target: string, instrument = SPOT.id): Ticket => ({ instrument, side, stop: { price: stop }, targets: [{ price: target }] });

describe('which venues get a desk (open item 26)', () => {
  const cfg = (o: Record<string, string>) => loadConfig({ ADMIN_TOKEN: 'x'.repeat(32), NOTIFIERS: '', ...o });
  it('paper: every perp and spot venue in VENUES, perps first', () => {
    expect(deskVenues(cfg({}))).toEqual([{ venue: 'binance-usdm', kind: 'usdm' }, { venue: 'binance-spot', kind: 'spot' }]);
    expect(deskVenues(cfg({ VENUES: 'binance-spot,hyperliquid,binance-usdm' })).map((d) => d.venue)).toEqual(['hyperliquid', 'binance-usdm', 'binance-spot']);
  });
  it('live: only the execution venues, spot included', () => {
    const live = { MODE: 'live', LIVE_CONFIRM: 'I_UNDERSTAND', BINANCE_TRADE_KEY: 'k'.repeat(16), BINANCE_TRADE_SECRET: 's'.repeat(16), BINANCE_READ_KEY: 'r'.repeat(16), BINANCE_READ_SECRET: 't'.repeat(16) };
    expect(deskVenues(cfg({ ...live, EXECUTION_VENUES: 'binance-spot' }))).toEqual([{ venue: 'binance-spot', kind: 'spot' }]);
    expect(deskVenues(cfg({ ...live, EXECUTION_VENUES: 'binance-spot,binance-usdm' })).map((d) => d.venue)).toEqual(['binance-usdm', 'binance-spot']);
  });
  it('the spot paper venue simulates spot: stops on the last price, no reduce-only, no funding, no margin modes', () => {
    expect(paperCapabilities('spot')).toMatchObject({ stopTrigger: ['last'], reduceOnly: false, fundingIntervalH: 0, marginModes: [] });
  });
});

describe('a paper spot desk beside a perp desk on one trading DB (open item 26)', () => {
  it('a manual spot ticket buys with the spot taker fee; its stop triggers on the last price, not the mark', async () => {
    const w = world();
    await w.at(SPOT, '3000');
    const r = await w.spot.plan.placeTicket(ticket('long', '2700', '3600'));
    expect(r.ok, r.message).toBe(true);
    const id = r.tradeId!;
    const card = new CardRepo(w.store.db).get(r.cardId!)!;
    expect(card.leverage).toBeNull(); // spot: no leverage
    const en = w.store.fills(id).find((f) => f.role === 'en')!;
    // 0.1% taker from fee_schedule's binance-spot row, paid in the quote asset on paper
    expect([en.isMaker, en.fee.toFixed(), en.feeAsset]).toEqual([false, en.price.mul(en.qty).mul('0.001').toFixed(), 'USDT']);
    const orders = w.store.orders(id);
    expect(orders.map((o) => `${o.role}:${o.type}:${o.state}`)).toEqual(['en:market:filled', 'sl:stop_market:working', 'tp1:limit:working']);
    expect(orders.find((o) => o.role === 'sl')!.workingType).toBe('last');
    expect(w.store.trade(id)!.state).toBe('open');
    // a mark below the stop does nothing: spot stops follow trades
    await w.spot.paper.onMarkPrice(SPOT.id, D('2650'));
    await w.spot.broker.idle();
    expect(w.store.trade(id)!.state).toBe('open');
    await w.at(SPOT, '2690');
    await w.spot.paper.onTrade(SPOT.id, D('2690'));
    await w.spot.broker.idle();
    const t = w.store.trade(id)!;
    expect([t.state, t.exitReason]).toEqual(['closed', 'stop']);
    // never short: the target leg ended with the holding, nothing more was sold
    expect(w.store.orders(id).find((o) => o.role === 'tp1')!.state).toBe('expired');
    expect((await w.spot.paper.positions())).toEqual([]);
    expect(t.fundingTotal?.toFixed() ?? '0').toBe('0');
  });

  it('a target fill closes the trade and ends the stop (the coins are gone)', async () => {
    const w = world();
    await w.at(SPOT, '3000');
    const r = await w.spot.plan.placeTicket(ticket('long', '2700', '3300'));
    await w.spot.paper.onTrade(SPOT.id, D('3310'));
    await w.spot.broker.idle();
    const t = w.store.trade(r.tradeId!)!;
    expect([t.state, t.exitReason]).toEqual(['closed', 'target']);
    expect(w.store.orders(r.tradeId!).find((o) => o.role === 'sl')!.state).toBe('expired');
    await w.spot.paper.onTrade(SPOT.id, D('2600')); // the old stop's price: nothing left to sell
    expect(await w.spot.paper.positions()).toEqual([]);
  });

  it('long only: a short ticket is refused by the risk engine and a short card by the broker', async () => {
    const w = world();
    await w.at(SPOT, '3000');
    const r = await w.spot.plan.placeTicket(ticket('short', '3300', '2700'));
    expect([r.ok, r.codes]).toEqual([false, ['SPOT_LONG_ONLY']]);
    await expect(w.spot.broker.openTrade({
      symbol: 'ETHUSDT', venue: SPOT.venue, side: 'short', entryPrice: D(3000), stopPrice: D(3300), targetPrices: [D(2700)], qty: D('0.1'),
      riskAmount: D(30), entryType: 'market', midAtDecision: D(3000),
    })).rejects.toMatchObject({ code: 'SPOT_LONG_ONLY' });
    // and paper never sells coins it does not hold
    expect((await w.spot.paper.place({ clientId: 'trd_X-x-1', instrument: SPOT.id, role: 'x', side: 'sell', type: 'market', qty: D('0.1'), reduceOnly: false, closePosition: false })).reason).toBe('BALANCE_INSUFFICIENT');
  });

  it('heat and the loss limits count both desks: the spot desk sees the perp trade and the reverse', async () => {
    const w = world();
    await w.at(PERP, '100000');
    await w.at(SPOT, '3000');
    const perp = await w.perp.plan.placeTicket(ticket('long', '90000', '120000', PERP.id));
    expect(perp.ok, perp.message).toBe(true);
    const before = w.spot.plan.previewTicket(ticket('long', '2700', '3600'));
    const spot = await w.spot.plan.placeTicket(ticket('long', '2700', '3600'));
    expect(spot.ok, spot.message).toBe(true);
    const n = accountNumbers(w.sources, w.clock.now());
    const risk = w.store.activeTrades().reduce((s, t) => s + t.riskAmount.toNumber(), 0);
    expect(w.store.activeTrades().map((t) => t.venue).sort()).toEqual(['binance-spot', 'binance-usdm']);
    expect(n.heatPct).toBeCloseTo((risk / n.equity) * 100, 6);
    // the spot preview already counted the perp trade's heat (beta unknown: 1.5 × its risk)
    const perpRisk = w.store.trade(perp.tradeId!)!.riskAmount.toNumber();
    expect(before.heatPct!).toBeGreaterThan(((perpRisk * 1.5) / n.equity) * 100);
    // both fall 5%: the open loss today is the sum over both venues, in R
    await w.at(PERP, '95000');
    await w.at(SPOT, '2850');
    const m = accountNumbers(w.sources, w.clock.now());
    const r = (id: string, mark: number) => {
      const f = w.store.fills(id).find((x) => x.role === 'en')!;
      return ((f.price.toNumber() - mark) * f.qty.toNumber()) / w.store.trade(id)!.riskAmount.toNumber();
    };
    expect(m.lossTodayR).toBeCloseTo(r(perp.tradeId!, 95000) + r(spot.tradeId!, 2850), 6);
    // one position per instrument holds on the spot desk as on the perp desk
    expect(w.spot.plan.previewTicket(ticket('long', '2700', '3100')).rejections!.map((x) => x.code)).toContain('POSITION_OPEN');
  });
});

describe('a live spot desk (open item 26) on the fake spot exchange', () => {
  it('spotLiveExecution: a bracket through the broker; the reconciler on balances adopts nothing', async () => {
    const clock = new ManualClock(T0);
    const ex = new FakeSpot(clock);
    ex.syms.set('ETHUSDT', { base: 'ETH', quote: 'USDT', step: D('0.0001'), tick: D('0.01') });
    ex.setPrice('ETHUSDT', '3000');
    const cfg = loadConfig({
      ADMIN_TOKEN: 'x'.repeat(32), NOTIFIERS: '', MODE: 'live', LIVE_CONFIRM: 'I_UNDERSTAND', EXECUTION_VENUES: 'binance-spot',
      BINANCE_TRADE_KEY: ex.apiKey, BINANCE_TRADE_SECRET: ex.secret, BINANCE_READ_KEY: 'r'.repeat(16), BINANCE_READ_SECRET: 't'.repeat(16),
    });
    const store = new BrokerStore(new TradingRepo(openDb(':memory:', 'trading')).db);
    const { execution, client } = spotLiveExecution(cfg, {
      venue: 'binance-spot', clock, log: silent, store, instruments: () => [SPOT], fetch: ex.fetch, wsFactory: ex.wsFactory,
      onBanned: () => undefined, onStreamStatus: () => undefined,
    });
    await client.syncTime();
    const broker = new TradeBroker({ mode: 'live', execution, store, clock, instruments: [SPOT], sleep: async (ms) => clock.advance(ms), pollMs: 100, referencePrice: async () => ex.prices.get('ETHUSDT')! });
    const halts: string[] = [];
    const rec = new Reconciler({ broker, execution, store, clock, holdings: 'balance', instrumentOf: (s) => (s === 'ETHUSDT' ? SPOT.id : undefined), onHalt: (r) => halts.push(r) });
    ex.deposit('ETH', '2'); // the owner's own coins
    const id = await broker.openTrade({
      symbol: 'ETHUSDT', venue: 'binance-spot', side: 'long', entryPrice: D(3000), stopPrice: D(2700), targetPrices: [D(3600)], qty: D('0.1'),
      riskAmount: D(30), entryType: 'market', midAtDecision: D(3000),
    });
    expect(store.trade(id)!.state).toBe('open');
    expect(ex.listCount()).toBe(1); // one order list: stop and target
    const r = await rec.run();
    expect([r.actions, r.mismatches, halts]).toEqual([[], [], []]);
    expect(store.activeTrades()).toHaveLength(1); // the owner's 2 ETH were not adopted
    await broker.flattenAll('panic');
    expect([store.trade(id)!.state, store.trade(id)!.exitReason]).toEqual(['closed', 'panic']);
    expect(ex.balance('ETH').free.gte(2)).toBe(true); // the owner's coins stay
    broker.close();
  });
});

describe('instruments listed after startup reach the running desks (open item 12)', () => {
  it('a coin listed since startup trades on the paper desk once the exchange-info sync hands it over; a halt replaces it', async () => {
    const w = world();
    const NEW: Instrument = { ...SPOT, id: 'binance-spot:NEWUSDT' as InstrumentId, venueSymbol: 'NEWUSDT', canonical: 'NEW', base: 'NEW', onboardAt: OLD };
    w.market.upsertInstruments([NEW], w.clock.now()); // the exchange-info sync stored it; the desk started without it
    await w.at(NEW, '2');
    const card = { symbol: 'NEWUSDT', venue: SPOT.venue, side: 'long' as const, entryPrice: D(2), stopPrice: D('1.8'), targetPrices: [D('2.4')], qty: D(50), riskAmount: D(10), entryType: 'market' as const, midAtDecision: D(2) };
    await expect(w.spot.broker.openTrade(card)).rejects.toMatchObject({ code: 'UNKNOWN_INSTRUMENT' });
    // the sync hands the venue's list to every desk; another venue's instruments are ignored
    expect(syncDeskInstruments(w.spot, [SPOT, NEW, PERP])).toBe(1);
    expect(syncDeskInstruments(w.perp, [SPOT, NEW])).toBe(0);
    const id = await w.spot.broker.openTrade(card);
    expect(w.store.trade(id)!.state).toBe('open');
    await w.spot.broker.closeTrade(id, 'owner');
    await w.spot.broker.idle();
    expect(w.store.trade(id)!.state).toBe('closed');
    // a halt arrives with a later sync: paper refuses a new entry on it (exits would still go through)
    expect(syncDeskInstruments(w.spot, [{ ...NEW, status: 'halted' }])).toBe(0);
    const r = await w.spot.paper.place({ clientId: 'trd_Y-en-1', instrument: NEW.id, role: 'en', side: 'buy', type: 'market', qty: D(10), reduceOnly: false, closePosition: false });
    expect(r.reason).toBe('INSTRUMENT_NOT_TRADING');
  });
});
