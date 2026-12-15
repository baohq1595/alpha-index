import { beforeAll, describe, expect, it } from 'vitest';
import { D, floorToStep, ManualClock, type Book, type ChartRenderer, type ChartSpec, type Instrument, type InstrumentId, type OutboundMessage } from '@alpha/core';
import { CardRepo, MarketRepo, openDb, SignalRepo, TradingRepo } from '@alpha/db';
import { BrokerStore, PaperExecution, TradeBroker } from '@alpha/broker';
import { registerFamilies, SignalScanner, storeHistory, trend, type HistoryStore, type SignalFamily } from '@alpha/signals';
import { buildLevels } from '@alpha/analysis';
import { overlay, snapshot, type SnapshotSources } from '@alpha/snapshot';
import { analysedHistory, loadBars, VERSION } from '@alpha/signals/testing';
import { capabilities } from '@alpha/broker/testing';
import { type ContextSources, cardHtml, deskCommands, journalClosedTrades, journalView, maxSignalAge, positionsHtml, riskStateTick, stateCommands, manageExits, parseCardButton, pnlHtml, pnlSummary, PlanDesk } from '../src/index.ts';

const VENUE = 'binance-usdm';
const BTC_ID = 'binance-usdm:BTCUSDT' as InstrumentId;
const BARS = loadBars('BTCUSDT', '1d');
let hist: HistoryStore;
beforeAll(async () => {
  hist = await analysedHistory(BARS, ['1d']);
}, 120_000);

const INST: Instrument = {
  id: BTC_ID, venue: VENUE, venueSymbol: 'BTCUSDT', market: 'perp', canonical: 'BTC', base: 'BTC', quote: 'USDT', settle: 'USDT',
  status: 'trading', tickSize: D('0.1'), stepSize: D('0.001'), minNotional: D('5'), maxLeverage: 125, onboardAt: Date.UTC(2019, 8, 8),
};

/** A paper desk over the BTC daily fixture with trend in `paper`; the market is whatever `mark` says. */
function setup(o: {
  status?: 'paper' | 'research'; families?: SignalFamily<unknown>[]; levels?: boolean; renderer?: ChartRenderer; mode?: 'paper' | 'live';
  venueGate?: ContextSources['venueGate']; stopFillGapPct?: number; attention?: ContextSources['attention']; clockSkew?: ContextSources['clockSkew'];
} = {}) {
  const market = new MarketRepo(openDb(':memory:', 'market'));
  market.upsertVenue(VENUE, 'test', {}, 0);
  market.upsertInstruments([INST], 0);
  storeHistory(market, hist, VERSION);
  market.setUniverse(`perp_core@${VENUE}`, [BTC_ID], 0);
  const db = openDb(':memory:', 'trading');
  const trading = new TradingRepo(db);
  trading.seedDefaults(0);
  const signals = new SignalRepo(db);
  registerFamilies(signals, [trend], 0);
  if ((o.status ?? 'paper') === 'paper') signals.setStatus('trend@1.0.0', 'paper', 'test', 'paper trading', 0);
  const clock = new ManualClock(0);
  const marks = new Map<InstrumentId, { price: ReturnType<typeof D>; ts: number }>();
  const bookAt = (px: ReturnType<typeof D>): Book => ({
    instrument: BTC_ID, ts: clock.now(), bids: [[px.mul(0.9999).toDecimalPlaces(1), D(50)]], asks: [[px.mul(1.0001).toDecimalPlaces(1), D(50)]],
  });
  const paper = new PaperExecution({ venue: VENUE, capabilities: capabilities(), instruments: [INST], fees: trading, clock, books: { book: async () => bookAt(marks.get(BTC_ID)!.price) } });
  const store = new BrokerStore(db);
  const broker = new TradeBroker({ mode: 'paper', execution: paper, store, clock, instruments: [INST], sleep: async (ms) => clock.advance(ms) });
  const sent: OutboundMessage[] = [];
  const edited: Array<{ key: string; html: string }> = [];
  const cards = new CardRepo(db);
  const sources: ContextSources = {
    market, trading, store, mark: (i) => marks.get(i), staleFeeds: () => [],
    ...(o.mode === 'live' ? { accountMode: () => ({ margin: 'isolated' as const, positionMode: 'one_way' as const, multiAssets: false }) } : {}),
    ...(o.venueGate ? { venueGate: o.venueGate } : {}),
    ...(o.stopFillGapPct ? { stopFillGapPct: () => o.stopFillGapPct! } : {}),
    ...(o.attention ? { attention: o.attention } : {}),
    ...(o.clockSkew ? { clockSkew: o.clockSkew } : {}),
    // the snapshot's levels, from the real levels builder over the fixture's frames and events
    ...(o.levels ? { levels: (i: InstrumentId, t: number) => snapshot({ market, analysisVersion: VERSION, levels: buildLevels, risk: () => ({ state: 'ACTIVE', heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' }), pxRef: () => ({ ...marks.get(i)!, src: 'mark' }) }, i, t).levels.items } : {}),
  };
  const desk = new PlanDesk({
    sources,
    cards, signals, families: o.families ?? [trend], broker, clock, notify: async (m) => void sent.push(m), edit: async (key, e) => void edited.push({ key, ...e }), medianHoldHours: { 'trend@1.0.0': 24 * 12 }, ...(o.mode ? { mode: o.mode } : {}),
    // the plan view's levels, as the server wires them: overlay(snapshot, 'plan')
    ...(o.renderer ? { chart: { renderer: o.renderer, levels: (i: InstrumentId, t: number) => overlay(snapshot(snapSources(), i, t), 'plan').levels } } : {}),
  });
  const snapSources = (): SnapshotSources => ({
    market, analysisVersion: VERSION, levels: buildLevels, risk: () => ({ state: 'ACTIVE', heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' }),
    pxRef: (i) => ({ ...marks.get(i)!, src: 'mark' }),
  });
  /** move time and the market: mark, a fresh depth sample, and paper's view of the price */
  const at = async (t: number, px: number | ReturnType<typeof D>) => {
    clock.set(Math.max(clock.now(), t));
    const p = D(px);
    marks.set(BTC_ID, { price: p, ts: clock.now() });
    market.insertDepthSample(BTC_ID, clock.now(), p.toFixed(), 2, '80000000', '150000000');
    await paper.onMarkPrice(BTC_ID, p);
  };
  const scanner = new SignalScanner({ sources: { market, levels: () => [], risk: () => ({ state: 'ACTIVE', heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' }) }, signals, families: [trend], venues: [VENUE], clock });
  return { market, trading, signals, clock, paper, store, broker, desk, cards, sent, edited, at, scanner, snapSources, sources };
}

/** the first long trend signal in the fixture after 2021 warm-up, and the next day's open */
function firstLong(s: ReturnType<typeof setup>, from = Date.UTC(2021, 3, 1)) {
  for (const c of BARS) {
    if (c.closeTime < from) continue;
    s.clock.set(Math.max(s.clock.now(), c.closeTime + 15_000));
    const r = s.scanner.scan('1d', c.closeTime);
    const sig = r.signals.find((x) => x.side === 'long');
    if (sig) return { sig, next: BARS.find((b) => b.openTime === c.closeTime + 1)! };
  }
  throw new Error('no long signal');
}

describe('PlanDesk', () => {
  it('turns a paper-family signal into an open paper trade, end to end, once', async () => {
    const s = setup();
    const { sig, next } = firstLong(s);
    await s.at(sig.barCloseTime + 15_000, next.open);
    const out = await s.desk.onSignal({ ...sig, familyVersion: sig.familyVersion });
    expect(out.card?.verdict).toBe('ok');
    expect(out.card?.status).toBe('executed');
    const t = s.store.trade(out.tradeId!)!;
    expect(t.state).toBe('open');
    expect(t.cardId).toBe(out.card!.id);
    expect(t.familyVersionId).toBe('trend@1.0.0');
    // the card's numbers: entry at the mark, stop 3 × ATR20 of the signal bar under it, risk 0.5% × the vol multiplier
    const atr = hist.frames.find((f) => f.closeTime === sig.barCloseTime)!.values.atr20 as number;
    const c = out.card!;
    expect(c.entryPrice).toBe(floorToStep(next.open, INST.tickSize).toFixed()); // the mark floored to the tick
    expect(Number(c.entryPrice) - Number(c.stopPrice)).toBeCloseTo(3 * atr, 0);
    expect(s.store.orders(t.id).find((x) => x.role === 'en')!.qty!.toFixed()).toBe(c.qty);
    const sl = s.store.orders(t.id).find((x) => x.role === 'sl')!;
    expect(sl.triggerPrice!.toFixed()).toBe(c.stopPrice);
    expect(c.riskPct).toBeGreaterThan(0);
    expect(c.riskPct).toBeLessThanOrEqual(0.5);
    expect(s.cards.approvals(c.id)).toEqual([{ decision: 'auto_paper', channel: 'auto', decidedAt: c.createdAt, latencyMs: 0, refusedReason: null }]);
    // the same signal again (a re-scan of the bar) drafts nothing new
    const again = await s.desk.onSignal(sig);
    expect(again.skipped).toMatch(/already/);
    expect(s.store.activeTrades()).toHaveLength(1);
    // the open trade is in the account: an owner card on the same coin is refused, not doubled
    const reply = await deskCommands(s.desk, VENUE, 'telegram').plan({ command: 'plan', args: 'BTCUSDT', userId: 1, chatId: 1, isGroup: false, messageId: 1 });
    expect(reply?.html).toMatch(/POSITION_OPEN/);
    expect(s.store.activeTrades()).toHaveLength(1);
  }, 60_000);

  it('stores a rejected card with its codes and trades nothing', async () => {
    const s = setup();
    const { sig, next } = firstLong(s);
    await s.at(sig.barCloseTime + 15_000, next.open);
    s.trading.setTradingState('HALTED', 'panic', 'test', s.clock.now());
    const out = await s.desk.onSignal(sig);
    expect(out.card).toMatchObject({ verdict: 'rejected', status: 'rejected', rejectCodes: ['STATE_HALTED'] });
    expect(out.tradeId).toBeUndefined();
    expect(s.store.activeTrades()).toHaveLength(0);
  }, 60_000);

  it('drafts nothing for a family that is not in paper (no live broker before R3)', async () => {
    const s = setup({ status: 'research' });
    // research families are not scanned; feed the desk a signal row directly
    const out = await s.desk.onSignal({ id: 'sig_x', familyVersion: 'trend@1.0.0', instrument: BTC_ID, side: 'long', tf: '1d', barCloseTime: BARS[200]!.closeTime });
    expect(out).toMatchObject({ card: null, skipped: expect.stringMatching(/research/) });
  });

  it('a restart that scans a closed bar hours late trades nothing; within the age limit it trades', async () => {
    expect(maxSignalAge('1d')).toBe(72 * 60_000);
    expect(maxSignalAge('1h')).toBe(15 * 60_000);
    const late = setup();
    const { sig, next } = firstLong(late);
    // the desk was down at the close and came back 9 h later (7 Dec: 5 retail_ls trades opened this way)
    await late.at(sig.barCloseTime + 9 * 3_600_000, next.open);
    const out = await late.desk.onSignal(sig);
    expect(out).toMatchObject({ card: null, skipped: expect.stringMatching(/^stale signal: 540 min after its bar close \(max 72\)/) });
    expect(late.cards.bySignal(sig.id)).toBeFalsy();
    expect(late.store.activeTrades()).toHaveLength(0);
    // a Mac DarkWake ~17 min after the close is still inside the limit
    const ok = setup();
    const f = firstLong(ok);
    await ok.at(f.sig.barCloseTime + 17 * 60_000, f.next.open);
    const traded = await ok.desk.onSignal(f.sig);
    expect(traded.skipped).toBeUndefined();
    expect(traded.card?.verdict).toBe('ok');
  }, 60_000);

  describe('stale-feed retry (15 Dec: three signals lost to a wake with the streams still reconnecting)', () => {
    /** a desk whose BTC feeds are stale until `fresh()` is called, and the first long signal rejected for it 20 min after the close */
    async function staleAtClose() {
      const s = setup();
      const { sig, next } = firstLong(s);
      let stale = ['mark'];
      s.sources.staleFeeds = () => stale;
      await s.at(sig.barCloseTime + 20 * 60_000, next.open);
      const first = await s.desk.onSignal(sig);
      return { s, sig, next, first, fresh: () => void (stale = []) };
    }

    it('holds the signal, writes nothing while the feed stays stale, and trades on the same card once it is fresh', async () => {
      const { s, sig, next, first, fresh } = await staleAtClose();
      expect(first.card).toMatchObject({ verdict: 'rejected', status: 'rejected', rejectCodes: expect.arrayContaining(['STALE_FEED']) });
      expect(s.desk.heldForStaleFeeds()).toEqual([sig.id]);
      expect(s.store.activeTrades()).toHaveLength(0);
      // still stale a minute later: the stored card is untouched
      await s.at(sig.barCloseTime + 21 * 60_000, next.open);
      const [still] = await s.desk.retryStale();
      expect(still).toMatchObject({ skipped: expect.stringMatching(/still stale/) });
      expect(s.cards.get(first.card!.id)).toEqual(first.card);
      // the streams reconnect: the next loop drafts the card again and it trades
      fresh();
      await s.at(sig.barCloseTime + 22 * 60_000, next.open);
      const [done] = await s.desk.retryStale();
      expect(done!.tradeId).toBeDefined();
      expect(done!.card).toMatchObject({ id: first.card!.id, signalId: sig.id, verdict: 'ok', status: 'executed', rejectCodes: [], createdAt: sig.barCloseTime + 22 * 60_000 });
      expect(done!.card!.detail.staleRetry).toEqual({ firstDraftAt: first.card!.createdAt, firstCodes: first.card!.rejectCodes });
      expect(s.store.trade(done!.tradeId!)!.cardId).toBe(first.card!.id);
      expect(s.cards.approvals(first.card!.id)).toEqual([{ decision: 'auto_paper', channel: 'auto', decidedAt: done!.card!.createdAt, latencyMs: 0, refusedReason: null }]);
      expect(s.desk.heldForStaleFeeds()).toEqual([]);
      // the repo redrafts only a stale rejection: an executed card is never overwritten
      expect(s.cards.redraftStale(first.card!.id, { ...first.card!, status: 'rejected' })).toBe(false);
      expect(s.cards.get(first.card!.id)!.status).toBe('executed');
      // a re-scan of the bar drafts nothing new, and nothing is left to retry
      expect((await s.desk.onSignal(sig)).skipped).toMatch(/already/);
      expect(await s.desk.retryStale()).toEqual([]);
      expect(s.store.activeTrades()).toHaveLength(1);
    }, 60_000);

    it('feeds stale past the age limit: the stale rejection stays the record and nothing trades', async () => {
      const { s, sig, next, first, fresh } = await staleAtClose();
      fresh();
      await s.at(sig.barCloseTime + 73 * 60_000, next.open);
      const [late] = await s.desk.retryStale();
      expect(late).toMatchObject({ card: { id: first.card!.id, status: 'rejected' }, skipped: expect.stringMatching(/^feeds stayed stale until the signal was too old: 73 min/) });
      expect(s.cards.get(first.card!.id)!.rejectCodes).toContain('STALE_FEED');
      expect(s.desk.heldForStaleFeeds()).toEqual([]);
      expect(s.store.activeTrades()).toHaveLength(0);
    }, 60_000);

    it('fresh feeds but another rule refuses: the card takes that verdict and the retry ends', async () => {
      const { s, sig, next, first, fresh } = await staleAtClose();
      fresh();
      s.trading.setTradingState('HALTED', 'panic', 'test', s.clock.now());
      await s.at(sig.barCloseTime + 22 * 60_000, next.open);
      const [r] = await s.desk.retryStale();
      expect(r!.card).toMatchObject({ id: first.card!.id, status: 'rejected', rejectCodes: ['STATE_HALTED'] });
      expect(r!.card!.detail.staleRetry).toMatchObject({ firstCodes: expect.arrayContaining(['STALE_FEED']) });
      expect(s.desk.heldForStaleFeeds()).toEqual([]);
      expect(await s.desk.retryStale()).toEqual([]);
      expect(s.store.activeTrades()).toHaveLength(0);
    }, 60_000);

    it('a restart inside the age limit: the re-scan drafts the stale rejection again', async () => {
      const { s, sig, next, first, fresh } = await staleAtClose();
      fresh();
      await s.at(sig.barCloseTime + 30 * 60_000, next.open);
      // a new process: nothing held in memory, the card is in the DB
      const restarted = new PlanDesk({ sources: s.sources, cards: s.cards, signals: s.signals, families: [trend], broker: s.broker, clock: s.clock });
      const out = await restarted.onSignal(sig);
      expect(out.card).toMatchObject({ id: first.card!.id, status: 'executed' });
      expect(s.store.activeTrades()).toHaveLength(1);
    }, 60_000);
  });
});

describe('level exits through the desk', () => {
  const risk = () => ({ state: 'ACTIVE' as const, heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' as const });
  const withTemplate = (exitTemplate: unknown) => ({ ...trend, exitTemplate }) as SignalFamily<unknown>;

  it('a level stop comes from the snapshot levels and the card keeps the level id', async () => {
    // trend's signal with a level exit template on the desk's copy of the family (the registered definition is untouched)
    const s = setup({ families: [withTemplate({ stop: 'level', atrKey: 'atr20', targets: [{ r: 2 }] })], levels: true });
    const { sig, next } = firstLong(s);
    await s.at(sig.barCloseTime + 15_000, next.open);
    const out = await s.desk.onSignal(sig);
    expect(out.skipped).toBeUndefined();
    const c = out.card!;
    expect(c.stopRef).toMatch(/^level:L[0-9a-f]{10}$/);
    // the id is a level the snapshot shows at that moment; the stop sits a buffer under it
    const levels = snapshot({ market: s.market, analysisVersion: VERSION, levels: buildLevels, risk, pxRef: () => ({ price: next.open, ts: s.clock.now(), src: 'mark' }) }, BTC_ID, s.clock.now()).levels.items;
    const stopLv = levels.find((l) => `level:${l.id}` === c.stopRef)!;
    expect(stopLv.price.lt(c.entryPrice)).toBe(true);
    expect(Number(c.stopPrice)).toBeLessThan(stopLv.price.toNumber());
    if (c.verdict === 'ok') expect(s.store.orders(out.tradeId!).find((x) => x.role === 'sl')!.triggerPrice!.toFixed()).toBe(c.stopPrice);
  }, 60_000);

  it('a level target on a 50-day breakout is refused: nothing stands above a new high', async () => {
    const s = setup({ families: [withTemplate({ stop: { atrMult: 3 }, atrKey: 'atr20', targets: ['level'] })], levels: true });
    const { sig, next } = firstLong(s);
    await s.at(sig.barCloseTime + 15_000, next.open);
    const out = await s.desk.onSignal(sig);
    expect(out).toMatchObject({ card: null, skipped: expect.stringMatching(/^NO_LEVEL: 1 level target\(s\) wanted, 0/) });
  }, 60_000);
});

describe('event-risk blocks on cards (WP-15)', () => {
  const DAY = 86_400_000;
  /** the first long's card, drafted after `prep` wrote listing or unlock facts at the signal time */
  async function cardWith(prep: (s: ReturnType<typeof setup>, t: number) => void) {
    const s = setup();
    const { sig, next } = firstLong(s);
    const t = sig.barCloseTime + 15_000;
    prep(s, t);
    await s.at(t, next.open);
    const out = await s.desk.onSignal(sig);
    return { s, card: out.card!, tradeId: out.tradeId, html: cardHtml(out.card!, INST) };
  }

  it('an ordinary card carries the event facts it was judged on', async () => {
    const { card, html } = await cardWith(() => {});
    expect(card.verdict).toBe('ok');
    expect(card.detail.events).toMatchObject({ delistNotice: false, unlockPct30d: null });
    expect(html).toMatch(/Events: listed \d+ d ago · no delisting notice · unlocks unknown/);
  }, 60_000);

  it('a long on a coin listed under 30 days ago is refused with EVENT_LISTING_AGE', async () => {
    const { card, tradeId, html } = await cardWith((s, t) => s.market.addListing(BTC_ID, 'listed', t - 10 * DAY, 'test'));
    expect(card.rejectCodes).toContain('EVENT_LISTING_AGE');
    expect(tradeId).toBeUndefined();
    expect(html).toMatch(/listed 10 d ago/);
    expect(html).toMatch(/Rejected:.*EVENT_LISTING_AGE/);
  }, 60_000);

  it('a delisting notice blocks the card; a notice announced after the card time does not exist yet', async () => {
    const { card, html } = await cardWith((s, t) => s.market.addListing(BTC_ID, 'delist_notice', t + 5 * DAY, 'test', t - DAY));
    expect(card.rejectCodes).toContain('EVENT_DELIST_NOTICE');
    expect(html).toMatch(/<b>delisting notice<\/b> \(delist \d{4}-\d{2}-\d{2}\)/);
    const later = await cardWith((s, t) => s.market.addListing(BTC_ID, 'delist_notice', t + 5 * DAY, 'test', t + DAY));
    expect(later.card.rejectCodes).not.toContain('EVENT_DELIST_NOTICE');
  }, 60_000);

  it('a 2% team unlock in 10 days blocks a long with EVENT_UNLOCK; a 0.5% one does not', async () => {
    const big = await cardWith((s, t) => s.market.insertUnlocks([{ canonical: 'BTC', unlockAt: t + 10 * DAY, pctSupply: 2, kind: 'team', source: 'test' }], 0));
    expect(big.card.rejectCodes).toContain('EVENT_UNLOCK');
    expect(big.html).toMatch(/unlocks 30 d: team\+investor 2% \(next \d{4}-\d{2}-\d{2} 2% team\)/);
    const small = await cardWith((s, t) => s.market.insertUnlocks([{ canonical: 'BTC', unlockAt: t + 10 * DAY, pctSupply: 0.5, kind: 'investor', source: 'test' }], 0));
    expect(small.card.verdict).toBe('ok');
    expect(small.card.detail.events).toMatchObject({ unlockPct30d: 0.5 });
  }, 60_000);
});

describe('Telegram paper approvals', () => {
  /** an owner card from /plan, sent with its buttons */
  async function ownerCard(s: ReturnType<typeof setup>, o: { executeAuto?: boolean } = {}) {
    // the scan writes the signal; the auto-paper path is switched off by pausing trend after the scan
    const { sig, next } = firstLong(s);
    if (!o.executeAuto) s.signals.setStatus('trend@1.0.0', 'paused', 'test', 'owner cards only', s.clock.now());
    await s.at(sig.barCloseTime + 30_000, next.open);
    const cmds = deskCommands(s.desk, VENUE, 'telegram');
    const reply = await cmds.plan({ command: 'plan', args: 'btcusdt', userId: 1, chatId: 1, isGroup: false, messageId: 1 });
    expect(reply).toBeNull();
    const msg = s.sent.at(-1)!;
    const approve = parseCardButton(msg.buttons![0]!.data)!;
    const reject = parseCardButton(msg.buttons![1]!.data)!;
    return { sig, next, cmds, msg, approve, reject, card: s.cards.get(approve.cardId)! };
  }
  const tap = (cmds: ReturnType<typeof deskCommands>, data: string) => cmds.callback({ command: 'callback', args: data, userId: 1, chatId: 1, isGroup: false, messageId: 2 });

  it('sends the card with Approve/Reject; Approve re-checks and executes on paper, with the tap latency', async () => {
    const s = setup();
    const { cmds, msg, approve, card, next } = await ownerCard(s);
    expect(card).toMatchObject({ draftedBy: 'owner', status: 'pending', verdict: 'ok' });
    expect(msg.html).toContain('LONG BTCUSDT');
    expect(msg.buttons!.map((b) => b.label)).toEqual(['Approve', 'Reject']);
    expect(Buffer.byteLength(msg.buttons![0]!.data)).toBeLessThanOrEqual(64);
    // a forged nonce does nothing
    expect((await tap(cmds, `a:${card.id}:0000000000`)).html).toBe('Unknown card.');
    await s.at(s.clock.now() + 42_000, next.open.mul(1.001));
    const r = await tap(cmds, msg.buttons![0]!.data);
    expect(r.html).toMatch(/Executed on paper/);
    const after = s.cards.get(card.id)!;
    expect(after.status).toBe('executed');
    expect(s.store.trade(after.tradeId!)!.state).toBe('open');
    expect(s.cards.approvals(card.id)).toEqual([expect.objectContaining({ decision: 'approve', channel: 'telegram', latencyMs: 42_000, refusedReason: null })]);
    // a second tap cannot act twice
    expect((await tap(cmds, msg.buttons![0]!.data)).html).toMatch(/already executed/);
    expect(approve.action).toBe('a');
  }, 60_000);

  it('journal: the tap latency becomes a delay cost; an owner close is not the plan; /pnl adds it up (WP-20)', async () => {
    const s = setup();
    const { cmds, msg, card, next } = await ownerCard(s);
    // the price runs 0.1% away from the card while the owner takes 42 s to tap
    await s.at(s.clock.now() + 42_000, next.open.mul(1.001));
    await tap(cmds, msg.buttons![0]!.data);
    const tradeId = s.cards.get(card.id)!.tradeId!;
    await s.at(s.clock.now() + 3_600_000, next.open.mul(1.004));
    await s.broker.closeTrade(tradeId, 'owner');
    await s.broker.idle();
    expect(s.store.trade(tradeId)!.state).toBe('closed');
    expect(journalClosedTrades({ store: s.store, cards: s.cards, market: s.market })).toBe(1);
    expect(journalClosedTrades({ store: s.store, cards: s.cards, market: s.market })).toBe(0); // once
    const t = s.store.trade(tradeId)!;
    const en = s.store.fills(tradeId).filter((f) => f.role === 'en');
    const qty = en.reduce((a, f) => a + f.qty.toNumber(), 0);
    const rUnit = t.riskAmount.toNumber() / qty;
    // delay = (mid at the tap − card entry) in R, by hand
    const expected = (en[0]!.midAtDecision!.toNumber() - Number(card.entryPrice)) / rUnit;
    expect(expected).toBeGreaterThan(0);
    expect(t.delayCostR).toBeCloseTo(expected, 3);
    expect(t.followedPlan).toBe(false);
    expect(t.mfeR).toBeGreaterThan(0); // the exit was above the entry
    expect(t.maeR).toBeLessThanOrEqual(0);
    const p = pnlSummary(s.store, s.clock.now(), 7);
    expect(p).toMatchObject({ trades: 1, followed: 0, judged: 1 });
    expect(p.netUsd).toBeCloseTo(t.netPnl!.toNumber(), 6);
    expect(p.feesUsd).toBeCloseTo(t.feeEntry!.plus(t.feeExit!).toNumber(), 6);
    expect(p.delayCostR).toBeCloseTo(t.delayCostR!, 6);
    // the web journal: the same trade with its source and journal fields
    const v = journalView(s.store, s.cards, s.clock.now(), 7);
    expect(v.summary).toEqual(p);
    expect(v.trades).toHaveLength(1);
    expect(v.trades[0]).toMatchObject({ id: tradeId, source: t.familyVersionId, exitReason: 'owner', followedPlan: false, delayCostR: t.delayCostR, maeR: t.maeR, mfeR: t.mfeR });
    expect(v.trades[0]!.netUsd).toBeCloseTo(t.netPnl!.toNumber(), 9);
    expect(v.bySource).toEqual([{ source: t.familyVersionId, trades: 1, netR: t.netR, netUsd: t.netPnl!.toNumber(), wins: t.netR! > 0 ? 1 : 0 }]);
    const html = pnlHtml(p, 'paper');
    expect(html).toContain('1 closed trade');
    expect(html).toContain('Plan followed on 0 of 1');
    expect(html).toMatch(/Waiting for approval: −0\.\d\d R/);
  }, 60_000);

  it('refuses an approval after the 10-minute TTL', async () => {
    const s = setup();
    const { cmds, msg, card, next } = await ownerCard(s);
    await s.at(card.createdAt + 10 * 60_000 + 1, next.open);
    expect((await tap(cmds, msg.buttons![0]!.data)).html).toMatch(/Refused: TTL passed/);
    expect(s.cards.get(card.id)!.status).toBe('refused');
    expect(s.store.activeTrades()).toHaveLength(0);
    expect(s.cards.approvals(card.id)[0]).toMatchObject({ decision: 'approve', refusedReason: expect.stringMatching(/TTL/) });
  }, 60_000);

  it('refuses an approval when the price drifted more than 0.25 R, and accepts just inside it', async () => {
    const s = setup();
    const { cmds, msg, card } = await ownerCard(s);
    const entry = Number(card.entryPrice);
    const R = entry - Number(card.stopPrice);
    await s.at(s.clock.now() + 5_000, entry + 0.26 * R);
    expect((await tap(cmds, msg.buttons![0]!.data)).html).toMatch(/Refused: price moved 0\.26 R/);
    expect(s.store.activeTrades()).toHaveLength(0);

    const s2 = setup();
    const o2 = await ownerCard(s2);
    const e2 = Number(o2.card.entryPrice);
    await s2.at(s2.clock.now() + 5_000, e2 - 0.24 * (e2 - Number(o2.card.stopPrice)));
    expect((await tap(o2.cmds, o2.msg.buttons![0]!.data)).html).toMatch(/Executed on paper/);
  }, 60_000);

  it('without a chart renderer the card goes as text only', async () => {
    const { msg } = await ownerCard(setup());
    expect(msg.image).toBeUndefined();
  }, 60_000);

  it('a card carries its chart: the card tf candles, the plan view levels in plain words, its entry, stop and targets', async () => {
    const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const specs: ChartSpec[] = [];
    const renderer: ChartRenderer = { id: 'fake', render: async (spec) => (specs.push(spec), PNG) };
    const s = setup({ renderer });
    const { msg, card } = await ownerCard(s);
    expect(msg.image).toBe(PNG);
    expect(specs).toHaveLength(1);
    const spec = specs[0]!;
    expect(spec).toMatchObject({ width: 960, height: 540, title: 'BTCUSDT 1d · LONG · trend@1.0.0 · paper' });
    // the last (up to) 120 closed daily bars at the card time, oldest first
    const closed = BARS.filter((b) => b.closeTime <= card.createdAt).slice(-120);
    expect(spec.candles.length).toBeGreaterThan(60);
    expect(spec.candles.map((c) => c.closeTime)).toEqual(closed.map((b) => b.closeTime));
    expect(spec.candles.every((c) => c.tf === '1d')).toBe(true);
    // the plan layer is the stored card's numbers
    expect(spec.plan!.entry!.toFixed()).toBe(card.entryPrice);
    expect(spec.plan!.stop!.toFixed()).toBe(card.stopPrice);
    expect(spec.plan!.targets!.map((t) => t.toFixed())).toEqual(card.targetPrices);
    // the levels are the plan view's (the ids the render prints), labelled in plain words, never raw ids or codes
    const view = overlay(snapshot(s.snapSources(), BTC_ID, card.createdAt), 'plan').levels;
    expect(view.length).toBeGreaterThan(0);
    expect(spec.levels.map((l) => l.id)).toEqual(view.map((l) => l.id));
    for (const l of spec.levels) {
      expect(l.label).toMatch(/^(Resistance|Support|Swing high|Swing low|Open gap) (15m|1h|4h|daily|weekly)$|^(Yesterday's|Last week's|Today's|Most traded|Value area)/);
      expect(l.label).not.toContain(l.id);
    }
  }, 60_000);

  it('a renderer that fails never holds the card back', async () => {
    const renderer: ChartRenderer = { id: 'broken', render: async () => { throw new Error('boom'); } };
    const { msg, card } = await ownerCard(setup({ renderer }));
    expect(msg.image).toBeUndefined();
    expect(msg.html).toContain('LONG BTCUSDT');
    expect(card.status).toBe('pending');
  }, 60_000);

  it('the card message shows its outcome and loses its buttons: approved, refused, rejected, expired (open item 5)', async () => {
    // approved: one edit keyed like the sent card, the outcome first, the card after it, no validity line
    const s = setup();
    const a = await ownerCard(s);
    expect(s.sent.at(-1)!.key).toBe(`card:${a.card.id}`);
    expect((await tap(a.cmds, a.msg.buttons![0]!.data)).html).toMatch(/Executed on paper/);
    expect(s.edited).toHaveLength(1);
    expect(s.edited[0]!.key).toBe(`card:${a.card.id}`);
    expect(s.edited[0]!.html).toMatch(/^<b>APPROVED<\/b> on telegram · Executed on paper: trade trd_/);
    expect(s.edited[0]!.html).toContain('LONG BTCUSDT');
    expect(s.edited[0]!.html).not.toContain('Valid for');
    // a second tap settles nothing, so it edits nothing
    expect((await tap(a.cmds, a.msg.buttons![0]!.data)).html).toMatch(/already executed/);
    expect(s.edited).toHaveLength(1);

    // refused (drift)
    const s2 = setup();
    const b = await ownerCard(s2);
    const R = Number(b.card.entryPrice) - Number(b.card.stopPrice);
    await s2.at(s2.clock.now() + 5_000, Number(b.card.entryPrice) + 0.3 * R);
    await tap(b.cmds, b.msg.buttons![0]!.data);
    expect(s2.edited.map((e) => e.html.split('\n')[0])).toEqual([expect.stringMatching(/^<b>REFUSED<\/b> on telegram · price moved 0\.30 R/)]);

    // rejected on the web; a wrong nonce edits nothing
    const s3 = setup();
    const c = await ownerCard(s3);
    expect(await s3.desk.decline(c.card.id, 'wrong', 'web')).toMatchObject({ ok: false });
    expect(s3.edited).toHaveLength(0);
    await s3.desk.decline(c.card.id, c.card.nonce!, 'web');
    expect(s3.edited.map((e) => [e.key, e.html.split('\n')[0]])).toEqual([[`card:${c.card.id}`, '<b>REJECTED</b> on web · nothing traded.']]);

    // expired by the server loop
    const s4 = setup();
    const d = await ownerCard(s4);
    s4.clock.set(d.card.expiresAt + 1);
    expect(s4.desk.expire()).toBe(1);
    await s4.desk.edits();
    expect(s4.edited.map((e) => e.html.split('\n')[0])).toEqual(['<b>EXPIRED</b> · not approved within 10 min; nothing traded.']);
  }, 60_000);

  it('a failing edit never fails the decision', async () => {
    const s = setup();
    const a = await ownerCard(s);
    (s.desk as unknown as { o: { edit: unknown } }).o.edit = async () => { throw new Error('telegram down'); };
    expect((await tap(a.cmds, a.msg.buttons![1]!.data)).html).toBe('Card rejected.');
    expect(s.cards.get(a.card.id)!.status).toBe('declined');
  }, 60_000);

  it('records Reject, and expires cards nobody answered', async () => {
    const s = setup();
    const { cmds, msg, card } = await ownerCard(s);
    expect((await tap(cmds, msg.buttons![1]!.data)).html).toBe('Card rejected.');
    expect(s.cards.get(card.id)!.status).toBe('declined');
    expect(s.cards.approvals(card.id)[0]).toMatchObject({ decision: 'reject' });

    const s2 = setup();
    const o2 = await ownerCard(s2);
    s2.clock.set(o2.card.expiresAt + 1);
    expect(s2.desk.expire()).toBe(1);
    expect(s2.cards.get(o2.card.id)!.status).toBe('expired');
    expect(s2.desk.expire()).toBe(0);
  }, 60_000);
});

describe('exit management', () => {
  it('R5: exits manage only the broker\'s own venue (two desks share one store)', async () => {
    const s = setup();
    const { sig, next } = firstLong(s, Date.UTC(2023, 9, 1));
    await s.at(sig.barCloseTime + 15_000, next.open);
    const { tradeId } = await s.desk.onSignal(sig);
    const later = BARS.filter((x) => x.openTime >= next.openTime)[30]!;
    await s.at(later.closeTime + 1_000, later.close);
    const sls = () => s.store.orders(tradeId!).filter((o) => o.role === 'sl').length;
    const before = sls();
    // the same trade as if another venue's desk had opened it: this desk's exits leave it alone
    // (the symbol keeps the full instrument id, so its market data still resolves and a trail would be computed)
    s.store.db.prepare("UPDATE trades SET venue='hyperliquid', symbol=? WHERE id=?").run(BTC_ID, tradeId!);
    expect(await manageExits({ market: s.market, store: s.store, broker: s.broker, families: [trend] }, '1d', later.closeTime)).toEqual([]);
    expect(sls()).toBe(before);
    s.store.db.prepare('UPDATE trades SET venue=?, symbol=? WHERE id=?').run(VENUE, 'BTCUSDT', tradeId!);
    expect((await manageExits({ market: s.market, store: s.store, broker: s.broker, families: [trend] }, '1d', later.closeTime)).length).toBeGreaterThan(0);
  }, 60_000);

  it('trails an open paper trade at 3 ATR from the best close, ratcheting only, until the trail exits it', async () => {
    const s = setup();
    // the October 2023 breakout runs for months: the trail has room to work
    const { sig, next } = firstLong(s, Date.UTC(2023, 9, 1));
    await s.at(sig.barCloseTime + 15_000, next.open);
    const { tradeId } = await s.desk.onSignal(sig);
    expect(tradeId).toBeDefined();
    const stops: number[] = [];
    let closed = false;
    for (const b of BARS.filter((x) => x.openTime >= next.openTime).slice(0, 120)) {
      // the day's path for paper's stop: low (long stop check), then close
      await s.at(b.openTime + 60_000, b.low);
      if (s.store.trade(tradeId!)!.state === 'closed') { closed = true; break; }
      await s.at(b.closeTime + 1_000, b.close);
      const acts = await manageExits({ market: s.market, store: s.store, broker: s.broker, families: [trend] }, '1d', b.closeTime);
      const sl = s.store.orders(tradeId!).filter((o) => o.role === 'sl').at(-1)!;
      stops.push(sl.triggerPrice!.toNumber());
      if (acts.some((a) => a.action === 'close') || s.store.trade(tradeId!)!.state === 'closed') { closed = true; break; }
    }
    expect(stops.length).toBeGreaterThan(3);
    for (let k = 1; k < stops.length; k++) expect(stops[k]!).toBeGreaterThanOrEqual(stops[k - 1]!);
    expect(new Set(stops).size).toBeGreaterThan(1); // it moved
    expect(closed).toBe(true);
    expect(['stop', 'trail']).toContain(s.store.trade(tradeId!)!.exitReason);
  }, 60_000);

  it('maxHoldBars: exits at market at the close of the n-th bar counting the entry bar (retail_ls\'s 7-day hold)', async () => {
    const s = setup();
    const held = { ...trend, exitTemplate: { stop: trend.exitTemplate.stop, atrKey: 'atr20', targets: [], maxHoldBars: 3 } };
    const { sig, next } = firstLong(s, Date.UTC(2023, 9, 1));
    await s.at(sig.barCloseTime + 15_000, next.open);
    const { tradeId } = await s.desk.onSignal(sig);
    const bars = BARS.filter((x) => x.openTime >= next.openTime).slice(0, 3);
    for (const [k, b] of bars.entries()) {
      await s.at(b.closeTime + 1_000, b.close);
      const acts = await manageExits({ market: s.market, store: s.store, broker: s.broker, families: [held] }, '1d', b.closeTime);
      expect(acts.map((a) => a.action)).toEqual(k < 2 ? [] : ['time_exit']);
    }
    const tr = s.store.trade(tradeId!)!;
    expect([tr.state, tr.exitReason]).toEqual(['closed', 'time']);
    expect(tr.closedAt! - bars[2]!.closeTime).toBeLessThan(60_000);
  }, 60_000);
});

describe('daily and weekly loss stops end to end (R1 exit)', () => {
  const DAY = 86_400_000;
  /** a real paper trade on the fixture, stopped out: about −1 R after costs */
  async function stoppedOut(limits: { dailyLossR: number; weeklyLossR: number }) {
    const s = setup();
    s.trading.putRiskConfig({ ...s.trading.riskConfig().config, ...limits }, 'test', 0);
    const { sig, next } = firstLong(s);
    await s.at(sig.barCloseTime + 15_000, next.open);
    const { tradeId } = await s.desk.onSignal(sig);
    expect(s.store.trade(tradeId!)!.state).toBe('open');
    // /pos shows it with its stop distance
    expect(positionsHtml(s.sources, s.store, s.clock.now())).toMatch(/BTCUSDT<\/b> LONG .* stop .* R away/);
    const stop = s.store.orders(tradeId!).find((o) => o.role === 'sl')!.triggerPrice!.toNumber();
    await s.at(s.clock.now() + 3_600_000, stop * 0.995);
    await s.broker.idle();
    const t = s.store.trade(tradeId!)!;
    expect(t.state).toBe('closed');
    expect(t.exitReason).toBe('stop');
    expect(t.netR!).toBeLessThan(-1); // the stop plus costs
    const alerts: string[] = [];
    const tick = () => riskStateTick({ sources: s.sources, now: s.clock.now(), notify: async (m) => void alerts.push(m.html) });
    const cmds = stateCommands({ sources: s.sources, store: s.store, now: () => s.clock.now(), mode: 'paper' });
    const owner = (command: string) => ({ command, args: '', userId: 1, chatId: 1, isGroup: false, messageId: 7 });
    return { s, t, alerts, tick, cmds, owner, sig };
  }

  it('daily: the loss stop blocks new entries (STATE_REDUCING), /resume cannot lift it, the next UTC day does', async () => {
    const { s, t, alerts, tick, cmds, owner } = await stoppedOut({ dailyLossR: 1, weeklyLossR: 6 });
    const r = await tick();
    expect(r.changes.map((c) => [c.state, c.reason])).toEqual([['REDUCING', 'loss_daily']]);
    expect(r.lossTodayR).toBeCloseTo(-t.netR!, 6);
    expect(s.trading.tradingState()).toBe('REDUCING');
    expect(alerts[0]).toContain('ACTIVE → REDUCING');
    expect((await tick()).changes).toEqual([]); // once
    // a new card is refused by the risk engine
    const card = (await s.desk.planSymbol('BTCUSDT', VENUE)).card!;
    expect(card.verdict).toBe('rejected');
    expect(card.rejectCodes).toContain('STATE_REDUCING');
    expect((await cmds.resume(owner('resume'))).html).toMatch(/not done.*daily loss limit lifts when the period ends/);
    // next UTC day
    s.clock.set(Math.floor(s.clock.now() / DAY) * DAY + DAY + 60_000);
    expect((await tick()).changes.map((c) => [c.state, c.reason])).toEqual([['ACTIVE', 'loss_period_end']]);
    expect(alerts.at(-1)).toContain('REDUCING → ACTIVE');
    expect((await s.desk.planSymbol('BTCUSDT', VENUE)).card?.rejectCodes ?? []).not.toContain('STATE_REDUCING');
  }, 60_000);

  it('weekly: the stop holds through the next days and lifts on Monday 00:00 UTC; /halt and /resume move the state', async () => {
    const { s, tick, cmds, owner } = await stoppedOut({ dailyLossR: 1, weeklyLossR: 1 });
    expect((await tick()).changes.map((c) => c.reason)).toEqual(['loss_weekly']); // the longer stop is recorded
    const weekStart = (t: number) => { const d = Math.floor(t / DAY) * DAY; return d - ((new Date(d).getUTCDay() + 6) % 7) * DAY; };
    const monday = weekStart(s.clock.now()) + 7 * DAY;
    // the next day, still in the same week (or Monday itself if the loss was on a Sunday)
    const nextDay = Math.floor(s.clock.now() / DAY) * DAY + DAY + 60_000;
    if (nextDay < monday) {
      s.clock.set(nextDay);
      expect((await tick()).changes).toEqual([]);
      expect(s.trading.tradingState()).toBe('REDUCING');
    }
    s.clock.set(monday + 60_000);
    expect((await tick()).changes.map((c) => [c.state, c.reason])).toEqual([['ACTIVE', 'loss_period_end']]);
    // owner halt and resume, logged with the message id
    expect((await cmds.halt(owner('halt'))).html).toMatch(/REDUCING.*owner \/halt/);
    expect((await tick()).changes).toEqual([]); // a halt is not lifted by the job
    expect((await cmds.resume(owner('resume'))).html).toMatch(/ACTIVE/);
    const log = s.trading.db.prepare('SELECT to_state, reason, actor FROM risk_state_log ORDER BY id').all() as Array<{ to_state: string; reason: string; actor: string }>;
    expect(log.map((l) => `${l.to_state}:${l.reason.split(':')[0]}:${l.actor}`)).toEqual([
      'REDUCING:loss_weekly:risk-job', 'ACTIVE:loss_period_end:risk-job', 'REDUCING:halt:owner:msg7', 'ACTIVE:resume:owner:msg7',
    ]);
  }, 60_000);

  it('drawdown: 10% below the realised peak → REDUCING until /resume', async () => {
    const { s, tick, cmds, owner } = await stoppedOut({ dailyLossR: 50, weeklyLossR: 50 });
    // a 10% drawdown needs about 20 R at 0.5%; lower the drawdown limit to what one stopped trade loses
    const r0 = await tick();
    expect(r0.changes).toEqual([]);
    s.trading.putRiskConfig({ ...s.trading.riskConfig().config, drawdownMultPct: r0.drawdownPct / 4, reducingDrawdownPct: r0.drawdownPct / 2 }, 'test', s.clock.now());
    expect((await tick()).changes.map((c) => c.reason)).toEqual(['drawdown']);
    s.clock.set(s.clock.now() + 8 * DAY);
    expect((await tick()).changes).toEqual([]); // no period end for a drawdown
    expect((await cmds.resume(owner('resume'))).html).toMatch(/now <b>ACTIVE<\/b>/);
  }, 60_000);
});

describe('live desk (R3)', () => {
  it('trades live_half families only, checks with the live broker at half risk, and every card waits for Approve', async () => {
    const s = setup({ mode: 'live' });
    // $10k at half risk floors below one 0.001 BTC step on this 2021 stop distance (SIZE_ZERO): use $100k on both desks
    const rich = (d: ReturnType<typeof setup>) => d.trading.putRiskConfig({ ...d.trading.riskConfig().config, startingEquityUsd: '100000' }, 'owner', 0);
    rich(s);
    const { sig, next } = firstLong(s);
    await s.at(sig.barCloseTime + 15_000, next.open);
    // a paper family is not the live desk's
    expect((await s.desk.onSignal(sig)).skipped).toMatch(/is paper: not traded by the live desk/);
    s.signals.setStatus('trend@1.0.0', 'live_half', 'test', 'gate passed', s.clock.now());
    // the same signal on a paper desk, for the risk comparison
    const paperSide = setup();
    rich(paperSide);
    const ps = firstLong(paperSide);
    await paperSide.at(ps.sig.barCloseTime + 15_000, ps.next.open);
    const paperCard = (await paperSide.desk.onSignal(ps.sig)).card!;
    const out = await s.desk.onSignal(sig); // the skip stored nothing, so the same signal drafts now
    expect(out.card?.rejectCodes).toEqual([]);
    expect([out.card?.verdict, out.card?.status, out.tradeId]).toEqual(['ok', 'pending', undefined]);
    expect(s.store.activeTrades()).toEqual([]);
    expect(s.sent.at(-1)?.buttons?.map((b) => b.label)).toEqual(['Approve', 'Reject']);
    // live_half: half the paper risk
    expect(out.card!.riskPct!).toBeCloseTo(paperCard.riskPct! / 2, 9);
    const r = await s.desk.approve(out.card!.id, out.card!.nonce!, 'telegram');
    expect(r.message).toMatch(/^Executed on live: trade/);
  }, 60_000);

  it('clock skew: a card drafted while the clock is off is refused (CLOCK_SKEW), and so is an Approve that comes after it starts', async () => {
    const SKEWED = 'local clock is 812 ms behind v server time (limit 500 ms)';
    let skew: string | null = SKEWED;
    const s = setup({ mode: 'live', clockSkew: () => skew });
    s.trading.putRiskConfig({ ...s.trading.riskConfig().config, startingEquityUsd: '100000' }, 'owner', 0);
    s.signals.setStatus('trend@1.0.0', 'live_half', 'test', 'gate passed', s.clock.now());
    const { sig, next } = firstLong(s);
    await s.at(sig.barCloseTime + 15_000, next.open);
    const refused = await s.desk.onSignal(sig);
    expect(refused.card?.rejectCodes).toEqual(['CLOCK_SKEW']);
    expect(refused.card?.status).toBe('rejected');

    skew = null;
    const s2 = setup({ mode: 'live', clockSkew: () => skew });
    s2.trading.putRiskConfig({ ...s2.trading.riskConfig().config, startingEquityUsd: '100000' }, 'owner', 0);
    s2.signals.setStatus('trend@1.0.0', 'live_half', 'test', 'gate passed', s2.clock.now());
    const f = firstLong(s2);
    await s2.at(f.sig.barCloseTime + 15_000, f.next.open);
    const pending = (await s2.desk.onSignal(f.sig)).card!;
    expect(pending.status).toBe('pending');
    skew = SKEWED;
    const r = await s2.desk.approve(pending.id, pending.nonce!, 'web');
    expect(r).toMatchObject({ ok: false, message: 'Refused: fresh risk check: CLOCK_SKEW' });
    expect(s2.store.activeTrades()).toEqual([]);
  }, 60_000);
});

describe('Hyperliquid live rules on the desk (WP-46)', () => {
  const rich = (d: ReturnType<typeof setup>) => d.trading.putRiskConfig({ ...d.trading.riskConfig().config, startingEquityUsd: '100000' }, 'owner', 0);

  it('a live_half family needs its own ledger row on the venue to pass the gate: the desk asks for the card\'s venue', async () => {
    const asked: string[] = [];
    let pass = false;
    const s = setup({ mode: 'live', venueGate: (v, venue) => { asked.push(`${v}@${venue}`); return pass; } });
    rich(s);
    s.signals.setStatus('trend@1.0.0', 'live_half', 'test', 'gate passed', s.clock.now());
    const { sig, next } = firstLong(s);
    await s.at(sig.barCloseTime + 15_000, next.open);
    const refused = await s.desk.onSignal(sig);
    expect(refused.card?.rejectCodes).toEqual(['FAMILY_VENUE_GATE']);
    expect(asked).toEqual([`trend@1.0.0@${INST.venue}`]);
    pass = true;
    const s2 = setup({ mode: 'live', venueGate: () => pass });
    rich(s2);
    s2.signals.setStatus('trend@1.0.0', 'live_half', 'test', 'gate passed', s2.clock.now());
    const f = firstLong(s2);
    await s2.at(f.sig.barCloseTime + 15_000, f.next.open);
    expect((await s2.desk.onSignal(f.sig)).card?.rejectCodes).toEqual([]);
  }, 60_000);

  it('the venue\'s stop-fill gap reaches the risk check: the worst-case cap sizes the card down (stop_gap multiplier)', async () => {
    const plain = setup();
    const gap = setup({ stopFillGapPct: 10 });
    const cards = [];
    for (const d of [plain, gap]) {
      // trend's stop is wide, so at the default 2% the gap never binds: a 0.2% worst-case cap makes it
      d.trading.putRiskConfig({ ...d.trading.riskConfig().config, startingEquityUsd: '100000', maxWorstLossPct: 0.2 }, 'owner', 0);
      const { sig, next } = firstLong(d);
      await d.at(sig.barCloseTime + 15_000, next.open);
      cards.push((await d.desk.onSignal(sig)).card!);
    }
    const [a, b] = cards;
    expect(b!.riskPct!).toBeLessThan(a!.riskPct!);
    expect(Number(b!.qty)).toBeLessThan(Number(a!.qty));
    expect(b!.detail.multipliers).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'stop_gap' })]));
  }, 60_000);
});

describe('/panic (WP-31)', () => {
  it('HALTED first, then every open trade closed at market; /resume from HALTED in live needs a clean reconciliation', async () => {
    const s = setup();
    const { sig, next } = firstLong(s);
    await s.at(sig.barCloseTime + 15_000, next.open);
    const { tradeId } = await s.desk.onSignal(sig);
    expect(s.store.trade(tradeId!)!.state).toBe('open');
    const owner = { command: 'panic', args: '', userId: 1, chatId: 1, isGroup: false, messageId: 9 };
    const cmds = stateCommands({ sources: s.sources, store: s.store, now: () => s.clock.now(), mode: 'paper', broker: s.broker });
    const r = await cmds.panic(owner);
    await s.broker.idle();
    expect(r.html).toMatch(/PANIC<\/b>: flat in \d+\.\d s\. Trading state <b>HALTED<\/b>/);
    const t = s.store.trade(tradeId!)!;
    expect([t.state, t.exitReason]).toEqual(['closed', 'panic']);
    expect(s.store.activeTrades()).toEqual([]);
    expect(s.trading.tradingState()).toBe('HALTED');
    // a new card is refused while HALTED
    expect((await s.desk.planSymbol('BTCUSDT', VENUE)).card?.rejectCodes).toContain('STATE_HALTED');
    // live: a reconciliation with a mismatch keeps it HALTED; a clean one lifts it
    let mismatches: unknown[] = ['size:x'];
    const live = stateCommands({ sources: s.sources, store: s.store, now: () => s.clock.now(), mode: 'live', reconcile: async () => ({ mismatches }) });
    expect((await live.resume({ ...owner, command: 'resume' })).html).toMatch(/not done/);
    expect(s.trading.tradingState()).toBe('HALTED');
    mismatches = [];
    expect((await live.resume({ ...owner, command: 'resume' })).html).toMatch(/now <b>ACTIVE<\/b>/);
    const audit = s.trading.db.prepare("SELECT actor, detail_json AS payload FROM audit_log WHERE action = 'panic'").all() as Array<{ actor: string; payload: string }>;
    expect(audit.map((a) => [a.actor, JSON.parse(a.payload).flat])).toEqual([['owner:msg9', true]]);
  }, 60_000);
});

/** The first long signal is a breakout with no level above it: put the mark halfway between the two highest levels under it. */
async function insideRange(s: ReturnType<typeof setup>, open: ReturnType<typeof D>) {
  await s.at(s.clock.now() + 1_000, open);
  const under = s.sources.levels!(BTC_ID, s.clock.now()).filter((l) => l.price.lt(open)).sort((a, b) => b.price.comparedTo(a.price));
  const px = floorToStep(under[0]!.price.plus(under[1]!.price).div(2), INST.tickSize);
  await s.at(s.clock.now() + 1_000, px);
  return px;
}

describe('chat cards (WP-25)', () => {
  it('a card from level refs carries exactly the risk engine numbers, goes out with Approve / Reject and executes on Approve', async () => {
    const s = setup({ levels: true });
    const { next } = firstLong(s);
    s.signals.setStatus('trend@1.0.0', 'paused', 'test', 'no auto cards', s.clock.now());
    const px = await insideRange(s, next.open);
    const now = s.clock.now();
    const levels = s.sources.levels!(BTC_ID, now);
    const below = levels.filter((l) => l.price.lt(px)).sort((a, b) => b.price.comparedTo(a.price));
    const above = levels.filter((l) => l.price.gt(px)).sort((a, b) => a.price.comparedTo(b.price));
    // the nearest levels on each side: a stop under the price and a target over it
    const stopL = below[0]!;
    const tgtL = above[0]!;
    const out = await s.desk.draftFromLevels({ instrument: BTC_ID, side: 'long', stopLevelId: stopL.id, targetLevelIds: [tgtL.id], thesis: 'Reclaim of the range.', invalidation: 'Daily close below the stop level.' });
    const c = out.card!;
    expect(c).toMatchObject({ draftedBy: 'llm', signalId: null, familyVersionId: null, entryRef: 'mark', stopRef: `level:${stopL.id}`, targetRefs: [`level:${tgtL.id}`] });
    // the same draft through the risk engine directly gives the same numbers
    const { checkDraft } = await import('@alpha/risk');
    const { accountContext, beta60d, marketContext } = await import('../src/context.ts');
    const { config, version } = s.trading.riskConfig();
    const want = checkDraft({
      draft: { instrument: INST, side: 'long', entry: D(c.entryPrice), stop: D(c.stopPrice), targets: c.targetPrices.map((t) => D(t)), broker: 'paper', draftedBy: 'owner', medianHoldHours: 240, family: null },
      market: marketContext(s.sources, INST, now), configVersion: version, config,
      account: accountContext(s.sources, now, (i) => beta60d(s.market, i, `${VENUE}:BTCUSDT` as InstrumentId, now)),
    });
    const w = want.verdict === 'ok' ? want.card : want.partial;
    expect([c.qty, c.riskAmount, c.leverage, c.riskPct, c.verdict]).toEqual([w.qty?.toFixed() ?? null, w.riskAmount?.toFixed() ?? null, w.leverage ?? null, w.riskPct ?? null, want.verdict]);
    expect(c.entryPrice).toBe(floorToStep(px, INST.tickSize).toFixed());
    expect([c.verdict, c.rejectCodes]).toEqual(['ok', []]);
    if (c.verdict === 'ok') {
      const msg = s.sent.at(-1)!;
      expect(msg.html).toContain('· chat · paper');
      expect(msg.html).toContain('Thesis: Reclaim of the range.');
      expect(msg.buttons!.map((b) => b.label)).toEqual(['Approve', 'Reject']);
      const r = await deskCommands(s.desk, VENUE, 'telegram').callback({ command: 'callback', args: msg.buttons![0]!.data, userId: 1, chatId: 1, isGroup: false, messageId: 3 });
      expect(r.html).toMatch(/Executed on paper/);
    } else {
      expect(c.rejectCodes.length).toBeGreaterThan(0);
    }
  }, 60_000);

  it('an unknown level or a stop on the wrong side is refused with a code and no card', async () => {
    const s = setup({ levels: true });
    const { next } = firstLong(s);
    const px = await insideRange(s, next.open);
    const above = s.sources.levels!(BTC_ID, s.clock.now()).find((l) => l.price.gt(px))!;
    expect(await s.desk.draftFromLevels({ instrument: BTC_ID, side: 'long', stopLevelId: 'L0000000000', targetLevelIds: [above.id], thesis: 't', invalidation: 'i' }))
      .toMatchObject({ card: null, skipped: expect.stringMatching(/^NO_LEVEL: L0000000000/) });
    expect(await s.desk.draftFromLevels({ instrument: BTC_ID, side: 'long', stopLevelId: above.id, targetLevelIds: [above.id], thesis: 't', invalidation: 'i' }))
      .toMatchObject({ card: null, skipped: expect.stringMatching(/^BAD_GEOMETRY: the stop must be below the entry/) });
  }, 60_000);

  it('a third target is refused at draft time (TOO_MANY_TARGETS), and a stored 3-target card is refused at Approve before the broker', async () => {
    const s = setup({ levels: true });
    const { next } = firstLong(s);
    s.signals.setStatus('trend@1.0.0', 'paused', 'test', 'no auto cards', s.clock.now());
    const px = await insideRange(s, next.open);
    const levels = s.sources.levels!(BTC_ID, s.clock.now());
    const stopL = levels.filter((l) => l.price.lt(px)).sort((a, b) => b.price.comparedTo(a.price))[0]!;
    const above = levels.filter((l) => l.price.gt(px)).sort((a, b) => a.price.comparedTo(b.price));
    const before = s.sent.length;
    // the count is checked before the levels: three refs are refused whatever they point at
    const three = await s.desk.draftFromLevels({ instrument: BTC_ID, side: 'long', stopLevelId: stopL.id, targetLevelIds: [above[0]!.id, 'L1', 'L2'], thesis: 't', invalidation: 'i' });
    expect(three).toMatchObject({ card: null, skipped: expect.stringMatching(/^TOO_MANY_TARGETS: 3 targets/) });
    expect(s.sent.length).toBe(before);
    // a card stored with three targets before the cap (an old chat card) never reaches the broker: the fresh check refuses it
    const one = await s.desk.draftFromLevels({ instrument: BTC_ID, side: 'long', stopLevelId: stopL.id, targetLevelIds: [above[0]!.id], thesis: 't', invalidation: 'i' });
    const c = one.card!;
    expect(c.status).toBe('pending');
    const t1 = D(c.targetPrices[0]!);
    const targets = [t1, t1.mul(1.01), t1.mul(1.02)].map((t) => floorToStep(t, INST.tickSize).toFixed());
    s.cards.db.prepare('UPDATE plan_cards SET target_prices_json = ? WHERE id = ?').run(JSON.stringify(targets), c.id);
    const r = await s.desk.approve(c.id, c.nonce!, 'telegram');
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/fresh risk check: .*TOO_MANY_TARGETS/) });
    expect(s.cards.get(c.id)!.status).toBe('refused');
    expect(s.store.activeTrades()).toHaveLength(0);
  }, 60_000);
});

describe('web trade ticket', () => {
  async function ready(o: Parameters<typeof setup>[0] = {}) {
    const s = setup({ levels: true, ...o });
    const { sig, next } = firstLong(s);
    s.signals.setStatus('trend@1.0.0', 'paused', 'test', 'no auto cards', s.clock.now());
    const px = await insideRange(s, next.open);
    return { s, px, sig };
  }
  const tickets = (px: ReturnType<typeof D>) => ({
    instrument: BTC_ID, side: 'long' as const,
    stop: { price: px.mul(0.95).toFixed(2) }, targets: [{ price: px.mul(1.1).toFixed(2) }],
  });

  it('preview prices the ticket at the mark, sizes it like the risk engine and stores nothing', async () => {
    const { s, px } = await ready();
    const before = s.cards.recent?.(100)?.length;
    const q = s.desk.previewTicket(tickets(px));
    expect(q.verdict).toBe('ok');
    expect(q.entry).toBe(floorToStep(px, INST.tickSize).toFixed());
    const entry = Number(q.entry), stop = Number(q.stop), tgt = Number(q.targets![0]);
    expect(stop).toBeLessThanOrEqual(Number(px.mul(0.95).toFixed(2)));
    expect(q.rr![0]).toBeCloseTo((tgt - entry) / (entry - stop), 9);
    // size = the risk engine's own numbers on the same draft
    const { checkDraft } = await import('@alpha/risk');
    const { accountContext, beta60d, marketContext } = await import('../src/context.ts');
    const { config, version } = s.trading.riskConfig();
    const now = s.clock.now();
    const want = checkDraft({
      draft: { instrument: INST, side: 'long', entry: D(q.entry!), stop: D(q.stop!), targets: [D(q.targets![0]!)], broker: 'paper', draftedBy: 'owner', medianHoldHours: 240, family: null },
      market: marketContext(s.sources, INST, now), configVersion: version, config,
      account: accountContext(s.sources, now, (i) => beta60d(s.market, i, `${VENUE}:BTCUSDT` as InstrumentId, now)),
    });
    expect(want.verdict).toBe('ok');
    if (want.verdict === 'ok') expect([q.qty, q.riskAmount, q.leverage]).toEqual([want.card.qty.toFixed(), want.card.riskAmount.toFixed(), want.card.leverage]);
    expect(q.equity).toBe(10000);
    expect(s.store.activeTrades()).toHaveLength(0);
    if (before !== undefined) expect(s.cards.recent!(100).length).toBe(before);
  }, 60_000);

  it('place stores an owner card, approves it on the web channel and opens the trade with its stop and target', async () => {
    const { s, px, sig } = await ready();
    const q = s.desk.previewTicket(tickets(px));
    const r = await s.desk.placeTicket({ ...tickets(px), fromSignal: sig.id }, q.entry);
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/Executed on paper/);
    const card = s.cards.get(r.cardId!)!;
    expect(card).toMatchObject({ draftedBy: 'owner', status: 'executed', signalId: null, familyVersionId: null, entryRef: 'mark', stopRef: 'owner', targetRefs: ['owner'] });
    expect(card.detail).toMatchObject({ source: 'web_ticket', fromSignal: sig.id });
    const row = s.trading.db.prepare('SELECT decision, channel FROM approvals WHERE card_id=?').get(card.id);
    expect(row).toEqual({ decision: 'approve', channel: 'web' });
    const { openTradesView } = await import('../src/positions.ts');
    const [v] = openTradesView(s.sources, s.store, s.cards);
    expect(v).toMatchObject({ id: r.tradeId, side: 'long', source: 'ticket', stop: Number(card.stopPrice), targets: [Number(card.targetPrices[0])] });
    expect(v!.qty).toBeCloseTo(Number(card.qty), 9);
    // a second ticket on the same symbol is refused by the risk engine (one position per symbol)
    const again = await s.desk.placeTicket(tickets(px));
    expect(again.ok).toBe(false);
    expect(again.codes).toContain('POSITION_OPEN');
  }, 60_000);

  it('a radar Watch ticket is capped at 0.25% risk through Place, and carries its origin to the card', async () => {
    const { s, px } = await ready();
    const t = { ...tickets(px), origin: 'radar:att_0123456789ab' };
    const q = s.desk.previewTicket(t);
    expect(q.riskPct).toBeCloseTo(0.25, 12); // BTC in perp_core: base 0.5%, halved by the cap
    expect(q.multipliers).toEqual([{ name: 'radar_cap', value: 0.5 }]);
    const r = await s.desk.placeTicket(t, q.entry);
    expect(r.ok).toBe(true);
    const card = s.cards.get(r.cardId!)!;
    expect(card.detail).toMatchObject({ origin: 'radar:att_0123456789ab' });
    expect(card.riskPct).toBeCloseTo(0.25, 12);
    // the size placed comes from the fresh check at approval, which keeps the cap
    const { openTradesView } = await import('../src/positions.ts');
    const [v] = openTradesView(s.sources, s.store, s.cards);
    expect(v!.qty).toBeCloseTo(Number(card.qty), 9);
    // with a family signal the cap does not apply (a Candidate uses the family's exits and its normal risk)
    expect(s.desk.previewTicket({ ...t, fromSignal: 'sig_x' }).riskPct).toBeCloseTo(0.5, 12);
  }, 60_000);

  it('ATTN_CHASE refuses a long from the normal ticket too (hard block), not a short', async () => {
    const until = Date.UTC(2030, 0, 1);
    const { s, px } = await ready({ attention: () => ({ chase: { label: 'Blow-off', eventId: 'att_x', until }, unshortable: null, depth2PctUsd: null, depth2MaxShare: 0.05, squeezeFunding8h: -0.001, shortStopMin: null }) });
    const q = s.desk.previewTicket(tickets(px));
    expect(q.verdict).toBe('rejected');
    expect(q.rejections!.map((x) => x.code)).toContain('ATTN_CHASE');
    const r = await s.desk.placeTicket(tickets(px), q.entry);
    expect(r).toMatchObject({ ok: false, codes: expect.arrayContaining(['ATTN_CHASE']) });
    const short = s.desk.previewTicket({ ...tickets(px), side: 'short', stop: { price: px.mul(1.05).toFixed(2) }, targets: [{ price: px.mul(0.9).toFixed(2) }] });
    expect(short.rejections?.map((x) => x.code) ?? []).not.toContain('ATTN_CHASE');
  }, 60_000);

  it('a closed ticket trade reaches the web journal as source ticket', async () => {
    const { s, px } = await ready();
    const q = s.desk.previewTicket(tickets(px));
    const r = await s.desk.placeTicket(tickets(px), q.entry);
    expect(r.ok).toBe(true);
    await s.at(s.clock.now() + 3_600_000, px.mul(1.01));
    await s.broker.closeTrade(r.tradeId!, 'owner');
    await s.broker.idle();
    journalClosedTrades({ store: s.store, cards: s.cards, market: s.market });
    const v = journalView(s.store, s.cards, s.clock.now(), null);
    expect(v.trades.map((t) => [t.id, t.source, t.exitReason])).toEqual([[r.tradeId, 'ticket', 'owner']]);
    expect(v.bySource.map((x) => x.source)).toEqual(['ticket']);
    expect(v.summary.days).toBeNull();
  }, 60_000);

  it('place refuses when the price moved more than the drift limit since the preview, and stores no card', async () => {
    const { s, px } = await ready();
    const q = s.desk.previewTicket(tickets(px));
    const risk = Number(q.entry) - Number(q.stop);
    await s.at(s.clock.now() + 5_000, D(q.entry!).plus(risk * 0.3));
    const r = await s.desk.placeTicket(tickets(px), q.entry);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/^DRIFT: the price moved 0\.\d\d R since your preview/);
    expect(r.cardId).toBeUndefined();
    expect(s.store.activeTrades()).toHaveLength(0);
  }, 60_000);

  it('invalid tickets say why: wrong side, too many targets, unknown level, other venue', async () => {
    const { s, px } = await ready();
    const t = tickets(px);
    expect(s.desk.previewTicket({ ...t, stop: { price: px.mul(1.01).toFixed(2) } })).toMatchObject({ verdict: 'invalid', error: expect.stringMatching(/^BAD_GEOMETRY: the stop must be below/) });
    expect(s.desk.previewTicket({ ...t, side: 'short' })).toMatchObject({ verdict: 'invalid', error: expect.stringMatching(/^BAD_GEOMETRY: the stop must be above/) });
    expect(s.desk.previewTicket({ ...t, targets: [t.targets[0]!, t.targets[0]!, t.targets[0]!] })).toMatchObject({ verdict: 'invalid', error: expect.stringMatching(/^TARGETS/) });
    expect(s.desk.previewTicket({ ...t, stop: { levelId: 'L0000000000' } })).toMatchObject({ verdict: 'invalid', error: expect.stringMatching(/^NO_LEVEL/) });
    expect(s.desk.previewTicket({ ...t, instrument: 'binance-spot:BTCUSDT' as InstrumentId })).toMatchObject({ verdict: 'invalid', error: expect.stringMatching(/^UNKNOWN_INSTRUMENT/) });
    expect((await s.desk.placeTicket({ ...t, stop: { price: px.mul(1.01).toFixed(2) } })).ok).toBe(false);
  }, 60_000);

  it('a level stop and target resolve to level refs on the card', async () => {
    const { s, px } = await ready();
    const levels = s.sources.levels!(BTC_ID, s.clock.now());
    const below = levels.filter((l) => l.price.lt(px)).sort((a, b) => b.price.comparedTo(a.price));
    const above = levels.filter((l) => l.price.gt(px)).sort((a, b) => a.price.comparedTo(b.price));
    const r = await s.desk.placeTicket({ instrument: BTC_ID, side: 'long', stop: { levelId: below[0]!.id }, targets: [{ levelId: above[0]!.id }] });
    const card = s.cards.get(r.cardId!)!;
    expect([card.stopRef, card.targetRefs]).toEqual([`level:${below[0]!.id}`, [`level:${above[0]!.id}`]]);
  }, 60_000);

  it('a signal suggests the family template as the starting ticket', async () => {
    const { s, sig } = await ready();
    const sug = s.desk.suggestFromSignal(sig.id);
    expect(sug).toMatchObject({ side: 'long', instrument: BTC_ID, familyVersion: 'trend@1.0.0', stop: { price: expect.any(String) } });
    expect(s.desk.suggestFromSignal('nope')).toEqual({ error: 'UNKNOWN_SIGNAL: nope' });
  }, 60_000);
});
