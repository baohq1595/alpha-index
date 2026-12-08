import { describe, expect, it } from 'vitest';
import { D, ManualClock, type InstrumentId, type OutboundMessage } from '@alpha/core';
import { LedgerRepo, MarketRepo, openDb, SignalRepo, TradingRepo } from '@alpha/db';
import { BrokerStore, PaperExecution, TradeBroker } from '@alpha/broker';
import { registerFamilies, trend } from '@alpha/signals';
import { book, capabilities, FakeVenueData, instrument, VENUE } from '../../broker/test/helpers.ts';
import { loadBars } from '../../signals/test/helpers.ts';
import { killAction, ledgerFamilies, ownerStatusChange, runLedgerJob, scorecardHtml } from '../src/index.ts';

const inst = instrument();
const I = inst.id as InstrumentId;
// real BTC daily closes under the test instrument id (the daily series and the benchmark read them)
const BARS = loadBars('BTCUSDT', '1d').filter((b) => b.openTime >= Date.UTC(2024, 0, 1) && b.openTime < Date.UTC(2024, 3, 1)).map((b) => ({ ...b, instrument: I }));

/** n closed paper trades of trend@1.0.0, one a day: long at the close, exit the next close at `exit(k)` × entry */
async function world(n: number, exit: (k: number) => number) {
  const clock = new ManualClock(BARS[0]!.closeTime);
  const db = openDb(':memory:', 'trading');
  const trading = new TradingRepo(db);
  trading.seedDefaults(0);
  trading.addFee(VENUE, 'maker', '0.0002', 0, 0);
  trading.addFee(VENUE, 'taker', '0.0005', 0, 0);
  const signals = new SignalRepo(db);
  registerFamilies(signals, [trend], 0);
  const market = new MarketRepo(openDb(':memory:', 'market'));
  market.upsertVenue(VENUE, 'test', {}, 0);
  market.upsertInstruments([inst], 0);
  market.insertCandles(BARS, 0);
  const data = new FakeVenueData([inst]);
  const paper = new PaperExecution({ venue: VENUE, capabilities: capabilities(), instruments: [inst], fees: trading, clock, books: data });
  const store = new BrokerStore(db);
  const broker = new TradeBroker({ mode: 'paper', execution: paper, store, clock, instruments: [inst], sleep: async (ms) => clock.advance(ms) });
  const at = (p: number) => data.set(book(I, [[String(p * 0.9999), '100']], [[String(p * 1.0001), '100']], clock.now()));
  for (let k = 0; k < n; k++) {
    const b = BARS[k + 1]!;
    clock.set(b.closeTime + 1000);
    const px = b.close.toNumber();
    at(px);
    const id = await broker.openTrade({
      symbol: 'BTCUSDT', venue: VENUE, side: 'long', entryPrice: D(px), stopPrice: D(px * 0.95), targetPrices: [], qty: D('0.01'),
      riskAmount: D(px * 0.05 * 0.01), entryType: 'market', midAtDecision: D(px), familyVersionId: 'trend@1.0.0',
    });
    clock.set(BARS[k + 2]!.closeTime + 1000);
    at(px * exit(k));
    await broker.closeTrade(id, 'trail');
  }
  await broker.idle();
  return { clock, store, market, signals, ledger: new LedgerRepo(db) };
}

const opts = (w: Awaited<ReturnType<typeof world>>) => ({
  market: w.market, store: w.store, ledger: w.ledger, signals: w.signals, families: [], now: w.clock.now(), riskPct: 0.5, benchmark: I, bootstrapResamples: 500,
});

describe('daily ledger job', () => {
  it('stores the stats of closed paper trades; a losing run trips the CI kill rule but paper is not acted on', async () => {
    const w = await world(15, () => 0.98); // every trade loses ~0.4 R plus costs
    const [r] = runLedgerJob(opts(w));
    expect(r!.row).toMatchObject({ familyVersionId: 'trend@1.0.0', n: 15, gatePass: false, killFlag: 'kill' });
    expect(r!.row.meanR!).toBeLessThan(-0.4);
    expect(r!.row.ciHigh!).toBeLessThan(0);
    expect(r!.action).toBeNull();
    expect(w.signals.version('trend@1.0.0')!.status).toBe('research');
    const stored = w.ledger.latest('trend@1.0.0')[0]!;
    expect(stored).toMatchObject({ n: 15, killFlag: 'kill' });
    expect((stored.detail.gate as { checks: unknown[] }).checks).toHaveLength(6);
    // re-running the same day overwrites the row
    runLedgerJob(opts(w));
    expect(w.ledger.latest()).toHaveLength(1);
    expect(scorecardHtml(w.ledger, w.signals)).toMatch(/trend@1\.0\.0<\/b> · research · 15 trades\nAverage -0\.\d\d R per trade[\s\S]*Gate: not passed \(\d\/6 checks; failing: [^)]*ci_low[\s\S]*Warning:<\/b> kill/);
  }, 60_000);

  it('WP-45: one row per venue next to every venue together; the gate is read per venue; kill rules act on the whole', async () => {
    const w = await world(15, (k) => (k % 3 === 0 ? 0.98 : 1.03));
    // the first five trades were on a second venue (relabelled: the paper broker above runs one venue)
    w.store.db.prepare("UPDATE trades SET venue='hyperliquid' WHERE id IN (SELECT id FROM trades ORDER BY opened_at LIMIT 5)").run();
    const [r] = runLedgerJob({ ...opts(w), benchmarkOf: () => I });
    expect([r!.row.venue, r!.row.n]).toEqual(['*', 15]);
    expect(r!.venues.map((v) => [v.venue, v.n])).toEqual([['hyperliquid', 5], [VENUE, 10]]);
    expect(w.ledger.latest('trend@1.0.0').map((x) => [x.venue, x.n])).toEqual([['*', 15]]);
    expect(w.ledger.latest('trend@1.0.0', 'hyperliquid').map((x) => x.n)).toEqual([5]);
    expect(w.ledger.latestByVenue('trend@1.0.0').map((x) => x.venue)).toEqual(['*', 'hyperliquid', VENUE]);
    expect(scorecardHtml(w.ledger, w.signals)).toMatch(/On hyperliquid: 5 trades, average [+-]\d\.\d\d R, gate not passed\nOn [^:]+: 10 trades/);
    const f = ledgerFamilies(w.signals, w.ledger).find((x) => x.version === 'trend@1.0.0')!;
    expect([f.stats?.venue, f.venues.map((v) => v.venue)]).toEqual(['*', ['hyperliquid', VENUE]]);
  }, 60_000);

  it('a live family that trips a kill rule is killed by the job', async () => {
    const w = await world(15, () => 0.98);
    w.signals.setStatus('trend@1.0.0', 'live_half', 'test', 'test', 0);
    const [r] = runLedgerJob(opts(w));
    expect(r!.action).toBe('killed');
    expect(w.signals.version('trend@1.0.0')!.status).toBe('killed');
  }, 60_000);

  it('a live family whose Sharpe falls under 0.5× the backtest\'s is moved to live_half, audited and alerted', async () => {
    const w = await world(40, (k) => (k % 3 === 0 ? 0.985 : 1.012));
    const base = runLedgerJob(opts(w))[0]!;
    const live = base.row.sharpeLive!;
    expect(base.kill.flag).toBeNull();
    expect(base.report.daily.days).toBeGreaterThanOrEqual(30);
    expect(live).toBeGreaterThan(0);
    w.signals.setStatus('trend@1.0.0', 'live', 'test', 'test', 0);
    const sent: OutboundMessage[] = [];
    // the backtest's Sharpe 2.5× the live one: ratio 0.4 (half); its trades lose far worse runs, so no drawdown pause
    const reference = () => ({ sharpeDaily: live / 0.4, tradeR: [-3, -3, 1, 1], source: 'test' });
    const [r] = runLedgerJob({ ...opts(w), reference, notify: (m) => sent.push(m) });
    expect(r!.kill.flag).toBe('half');
    expect(r!.kill.sharpeRatio).toBeCloseTo(0.4, 10);
    expect(r!.action).toBe('live_half');
    expect(w.signals.version('trend@1.0.0')!.status).toBe('live_half');
    const a = w.store.db.prepare("SELECT actor, detail_json FROM audit_log WHERE action='family.status' ORDER BY id DESC LIMIT 1").get() as { actor: string; detail_json: string };
    expect(a.actor).toBe('ledger');
    expect(JSON.parse(a.detail_json)).toMatchObject({ from: 'live', to: 'live_half', reason: expect.stringMatching(/0\.40× the backtest's \(< 0\.5×\): half size/) });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ severity: 'high', audience: 'owner', key: 'family_status:trend@1.0.0:live_half' });
    expect(sent[0]!.html).toMatch(/Kill rule: trend@1\.0\.0 live → live_half[\s\S]*half the normal risk/);
    // the next day the same flag on live_half does nothing more (it already trades at half risk)
    const [again] = runLedgerJob({ ...opts(w), reference, notify: (m) => sent.push(m) });
    expect([again!.kill.flag, again!.action, sent.length]).toEqual(['half', null, 1]);
  }, 60_000);

  it('implementation shortfall: a live family whose fills cost over half the backtest gross edge is paused', async () => {
    const w = await world(12, (k) => (k % 3 === 0 ? 0.985 : 1.012));
    // every trade: 5 bps taker fee and 1 bp slippage each way, on a stop 5% away: (2 × 0.0005 + 2 × 0.0001) / 0.05 = 0.024 R
    const t = runLedgerJob(opts(w))[0]!;
    const sharpe = t.row.sharpeLive!;
    w.signals.setStatus('trend@1.0.0', 'live', 'test', 'test', 0);
    const ref = (grossEdgeR: number) => () => ({ sharpeDaily: sharpe / 2, tradeR: [-3, -3, 1, 1], grossEdgeR, source: 'test' });
    const fine = runLedgerJob({ ...opts(w), reference: ref(0.06) })[0]!; // limit 0.03 R
    expect(fine.kill.shortfallMedianR).toBeCloseTo(0.024, 3);
    expect([fine.kill.flag, fine.action]).toEqual([null, null]);
    const [r] = runLedgerJob({ ...opts(w), reference: ref(0.04) }); // limit 0.02 R
    expect(r!.kill).toMatchObject({ flag: 'pause', shortfallLimitR: 0.02 });
    expect(r!.action).toBe('paused');
    expect(w.signals.version('trend@1.0.0')!.status).toBe('paused');
    expect((w.ledger.latest('trend@1.0.0')[0]!.detail.reference as { grossEdgeR: number }).grossEdgeR).toBe(0.04);
  }, 60_000);

  it('V[SR] across trials: the deflated Sharpe uses the backtest Sharpes of every version of the family', async () => {
    const w = await world(12, (k) => (k % 3 === 0 ? 0.985 : 1.012));
    const alone = runLedgerJob(opts(w))[0]!;
    expect(alone.report.dsr).toMatchObject({ varianceSource: 'estimator', trialSharpes: 0, trialVariance: null });
    // a second version of the family with its own backtest: two trials, Sharpes 0 and 1 → variance 0.5 (over the estimator's ≈ 1/(T − 1) of a 2-week series)
    registerFamilies(w.signals, [{ ...trend, version: 'trend@9.0.0', exitTemplate: { ...trend.exitTemplate, stop: { atrMult: 2 } } }], 0);
    const sharpes: Record<string, number> = { 'trend@1.0.0': 0, 'trend@9.0.0': 1 };
    const reference = (v: string) => ({ sharpeDaily: sharpes[v]!, tradeR: [1, -1], source: v });
    const [r] = runLedgerJob({ ...opts(w), reference });
    expect(r!.report.dsr).toMatchObject({ varianceSource: 'trials', trialSharpes: 2, nTrials: 2 });
    expect(r!.report.dsr.variance).toBeCloseTo(0.5, 12);
    expect(r!.row.dsr!).toBeLessThan(alone.row.dsr!);
    expect(w.ledger.latest('trend@1.0.0')[0]!.detail.dsrVariance).toMatchObject({ source: 'trials', trialSharpes: 2 });
  }, 60_000);

  it('maps each kill flag to the status move it makes', () => {
    expect(killAction('live', 'half')).toBe('live_half');
    expect(killAction('live_half', 'half')).toBeNull();
    expect(killAction('live', 'pause')).toBe('paused');
    expect(killAction('live_half', 'kill')).toBe('killed');
    expect(killAction('paper', 'kill')).toBeNull();
    expect(killAction('live', null)).toBeNull();
  });

  it('only the gate opens live: the owner cannot move a family to live_half without a passing stats row', async () => {
    const w = await world(3, (k) => (k % 2 ? 1.03 : 0.99));
    w.signals.setStatus('trend@1.0.0', 'paper', 'test', 'test', 0);
    expect(() => ownerStatusChange(w.signals, w.ledger, 'trend@1.0.0', 'live_half', 'try', w.clock.now())).toThrow(/no stats yet/);
    runLedgerJob(opts(w));
    expect(() => ownerStatusChange(w.signals, w.ledger, 'trend@1.0.0', 'live_half', 'try', w.clock.now())).toThrow(/not passed the promotion gate/);
    expect(w.signals.version('trend@1.0.0')!.status).toBe('paper');
  }, 60_000);
});
