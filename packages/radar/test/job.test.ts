import { describe, expect, it } from 'vitest';
import {
  D, ManualClock, TF_MS,
  type AnalysisEngine, type AttentionRequest, type AttentionResult, type Book, type Candle, type FundingRow, type Instrument,
  type InstrumentId, type OiRow, type SupplyRow, type Tf, type VenueData,
} from '@alpha/core';
import { AttentionRepo, MarketRepo, openDb } from '@alpha/db';
import { RadarJob, RadarView, smallCapUniverse, type RadarConfig } from '../src/index.ts';

const H = 3_600_000;
const DAY = 24 * H;
const T0 = Date.UTC(2026, 10, 1);
const VENUE = 'binance-usdm';

const inst = (sym: string): Instrument => ({
  id: `${VENUE}:${sym}USDT` as InstrumentId, venue: VENUE, venueSymbol: `${sym}USDT`, market: 'perp', canonical: sym, base: sym, quote: 'USDT', settle: 'USDT',
  status: 'trading', tickSize: D('0.0001'), stepSize: D('1'), minNotional: D('5'), maxLeverage: 20, onboardAt: T0 - 400 * DAY,
});
const COINS = { AAA: 40e6, BBB: 90e6, BIG: 2e9, USDC: 50e6, TINY: 1e6 } as const;

/** A fake USDT-M venue: flat 1h bars with ~$100k quote volume; AAA's last bar spikes 8x with 8x trades and buyers. */
class FakeVenue implements VenueData {
  readonly venue = VENUE;
  readonly schedule = { candleSyncDelayMs: 0 } as VenueData['schedule'];
  spikeAt = -1;
  oi = new Map<string, number>();
  /** hourly OI history the venue serves: coin -> contracts a day ago (unset: none served) */
  oiDayAgo = new Map<string, number>();
  histCalls = 0;
  constructor(private readonly clock: ManualClock) {}
  async instruments() { return Object.keys(COINS).map(inst); }
  async candles(i: InstrumentId, tf: Tf, from: number, to: number): Promise<Candle[]> {
    const out: Candle[] = [];
    for (let t = from; t <= to; t += TF_MS[tf]) {
      const spike = i.includes('AAA') && t === this.spikeAt;
      const qv = D(tf === '1h' ? 100_000 : 2_400_000).mul(spike ? 8 : 1);
      const close = spike ? D('1.12') : D('1.00');
      out.push({ instrument: i, tf, openTime: t, closeTime: t + TF_MS[tf] - 1, open: D('1.00'), high: spike ? D('1.15') : D('1.01'), low: D('0.99'), close,
        volume: qv, quoteVolume: qv, takerBuyQuote: qv.mul(spike ? '0.7' : '0.5'), trades: spike ? 8000 : 1000 });
    }
    return out;
  }
  fundingCalls = 0;
  oiCalls: Array<string | undefined> = [];
  async markPrices(): Promise<Map<InstrumentId, ReturnType<typeof D>>> { return new Map(Object.keys(COINS).map((s) => [inst(s).id, D('1.00')])); }
  async funding(i: InstrumentId): Promise<FundingRow[]> { this.fundingCalls++; return [{ instrument: i, fundingTime: this.clock.now() - 60_000, rate: D('0.0006'), intervalH: 8 }]; }
  async openInterest(i: InstrumentId, mark?: ReturnType<typeof D>): Promise<OiRow> {
    this.oiCalls.push(mark?.toString());
    const c = this.oi.get(i) ?? 5_000_000;
    return { instrument: i, ts: this.clock.now(), oiContracts: D(c), oiUsd: D(c) };
  }
  async openInterestHistory(i: InstrumentId, hours: number): Promise<OiRow[]> {
    this.histCalls++;
    const then = this.oiDayAgo.get(i);
    if (then === undefined) return [];
    const top = Math.floor(this.clock.now() / H) * H;
    return Array.from({ length: hours }, (_, k) => top - (hours - 1 - k) * H).map((ts) => ({ instrument: i, ts, oiContracts: D(then), oiUsd: D(then) }));
  }
  async book(): Promise<Book> { throw new Error('not used'); }
  subscribe() { return () => {}; }
  async circulatingSupply(i: InstrumentId): Promise<SupplyRow | null> {
    const cap = COINS[i.split(':')[1]!.replace('USDT', '') as keyof typeof COINS];
    return { instrument: i, ts: this.clock.now(), supply: D(cap), source: 'fake' }; // price 1.00
  }
}

/** A fake engine computing the two features the test checks from the bars it gets. */
const engine: AnalysisEngine = {
  id: 'fake', compute: async () => { throw new Error('not used'); }, versions: async () => ({}), spec: async () => ({}), close: async () => {},
  attention: async (r: AttentionRequest): Promise<AttentionResult> => {
    const last = r.bars.at(-1)!;
    const base = Number(r.bars.at(-2)?.quoteVolume ?? last.quoteVolume);
    const x = Number(last.quoteVolume) / base;
    return {
      version: r.version, closeTime: last.closeTime,
      features: {
        rvol: x, rvol_tod: r.tf === '1h' ? x : null, trades_x: x, avg_trade_x: 1, taker_share: Number(last.takerBuyQuote) / Number(last.quoteVolume),
        move_atr: x > 2 ? 4 : 0.1, chg_pct: x > 2 ? 12 : 0, donchian: x > 2 ? 1 : 0, upper_wick: 0.2, lower_wick: 0.1,
        qv: Number(last.quoteVolume), qv_24h: 2_400_000, trades: last.trades ?? null, atr: 0.02,
        run_bars: x > 2 ? 1 : 0, run_start_open: null, run_chg_pct: null, run_off_high_pct: null,
      },
    };
  },
};

function setup() {
  const clock = new ManualClock(T0 + 30 * DAY + 60_000);
  const market = new MarketRepo(openDb(':memory:', 'market'));
  market.upsertVenue(VENUE, 'test', {}, 0);
  market.upsertInstruments(Object.keys(COINS).map(inst), 0);
  const repo = new AttentionRepo(market.db);
  const venue = new FakeVenue(clock);
  const depthCalls: string[] = [];
  const job = new RadarJob({
    market, repo, engine, clock, priceOf: () => 1, listing: () => ({ listingAgeDays: 400, delistNotice: false }), feeRate: () => 0.0005,
    sampleDepth: async (_v, i) => { depthCalls.push(i); market.insertDepthSample(i, clock.now(), '1', 4, '60000', '120000'); },
  });
  return { clock, market, repo, venue, job, depthCalls };
}

describe('radar job', () => {
  it('builds the band from supply x price, without stablecoins, too-small or too-big coins, and keeps it point-in-time', async () => {
    const { job, venue, market, clock, repo } = setup();
    const r = await job.refreshBand(venue);
    expect(r).toMatchObject({ members: 2, failed: 0 });
    expect(market.universeAt(smallCapUniverse(VENUE), clock.now())).toEqual([`${VENUE}:AAAUSDT`, `${VENUE}:BBBUSDT`]);
    expect(repo.marketCapAt(`${VENUE}:AAAUSDT` as InstrumentId, clock.now(), DAY)?.mcapUsd).toBe('40000000');
    // the same day again reads the stored caps (no second supply call needed)
    expect((await job.refreshBand(venue)).members).toBe(2);
  });

  it('at a 1h close: stores bars with trades, OI, funding, depth, a frame per member, and an event for the spike', async () => {
    const { job, venue, market, clock, repo } = setup();
    await job.refreshBand(venue);
    const close = Math.floor(clock.now() / H) * H - 1; // the bar that just closed
    venue.spikeAt = close + 1 - H;
    // a day of OI history: AAA's coin OI was 4M 24 h ago, 5M now (+25%)
    market.insertOi([{ instrument: `${VENUE}:AAAUSDT` as InstrumentId, ts: clock.now() - DAY + 60_000, oiContracts: D(4_000_000), oiUsd: D(4_000_000) }]);
    const r = await job.onClose(venue, '1h', close);
    expect(r).toMatchObject({ members: 2, frames: 2, failed: [] });
    expect(r.newEvents).toHaveLength(1);
    const e = r.newEvents[0]!;
    expect(e).toMatchObject({ instrument: `${VENUE}:AAAUSDT`, tf: '1h', closeTime: close, trigger: 'rvol_tod_1h', label: 'blow_off', version: 'attention@1.0.0' });
    expect(e.facts.oi_chg_24h_pct).toBeCloseTo(25, 9);
    expect(e.finalAt).toBe(clock.now());
    expect(market.lastCandles(`${VENUE}:AAAUSDT` as InstrumentId, '1h', 1, close, clock.now())[0]!.trades).toBe(8000);
    // append-only: running the same close again writes nothing new
    const again = await job.onClose(venue, '1h', close);
    expect(again.frames).toBe(0);
    expect(again.newEvents).toEqual([]);
    expect(repo.events({ from: 0, to: clock.now() })).toHaveLength(1);
  });

  it('saves weight: one mark call, funding only after the next settlement, books renewed a third at a time unless the coin fires', async () => {
    const { job, venue, clock, depthCalls } = setup();
    await job.refreshBand(venue);
    const close = Math.floor(clock.now() / H) * H - 1;
    await job.onClose(venue, '1h', close);
    expect(venue.oiCalls).toEqual(['1', '1']); // the bulk mark is passed in, no per-coin premiumIndex
    expect(depthCalls).toHaveLength(2);
    const f0 = venue.fundingCalls;
    // next hour: the stored funding row (8 h interval) is still current, the books are 1 h old, nothing fires
    clock.advance(H);
    await job.onClose(venue, '1h', close + H);
    expect(venue.fundingCalls).toBe(f0);
    expect(depthCalls).toHaveLength(2);
    // AAA spikes the hour after: it alone gets a fresh book before its event is written
    clock.advance(H);
    venue.spikeAt = close + 1 + H;
    const r = await job.onClose(venue, '1h', close + 2 * H);
    expect(r.newEvents.map((e) => e.instrument)).toEqual([`${VENUE}:AAAUSDT`]);
    expect(depthCalls.slice(2)).toEqual([`${VENUE}:AAAUSDT`]);
    // once its sample is over 2 h old the quiet coin is renewed (one coin per close: a third of the band, oldest first)
    clock.advance(3 * H);
    await job.onClose(venue, '1h', close + 5 * H);
    expect(depthCalls.slice(3)).toContain(`${VENUE}:BBBUSDT`);
  });

  it('on a fresh database the 24 h OI change comes from the venue history, fetched once', async () => {
    const { job, venue, clock } = setup();
    await job.refreshBand(venue);
    const close = Math.floor(clock.now() / H) * H - 1;
    venue.spikeAt = close + 1 - H;
    venue.oiDayAgo.set(`${VENUE}:AAAUSDT`, 4_000_000);
    const r = await job.onClose(venue, '1h', close);
    expect(r.newEvents[0]).toMatchObject({ label: 'blow_off' });
    expect(r.newEvents[0]!.facts.oi_chg_24h_pct).toBeCloseTo(25, 9);
    expect(venue.histCalls).toBe(2); // both members asked once
    clock.advance(H);
    await job.onClose(venue, '1h', close + H);
    expect(venue.histCalls).toBe(3); // AAA has its day of samples now; BBB got none from the venue and asks again
  });

  it('the view lists the spike first with its label, and the protection facts block chasing it for 24 h', async () => {
    const { job, venue, clock, repo, market } = setup();
    await job.refreshBand(venue);
    const close = Math.floor(clock.now() / H) * H - 1;
    venue.spikeAt = close + 1 - H;
    market.insertOi([{ instrument: `${VENUE}:AAAUSDT` as InstrumentId, ts: clock.now() - DAY + 60_000, oiContracts: D(4_000_000), oiUsd: D(4_000_000) }]);
    await job.onClose(venue, '1h', close);
    const view = new RadarView(repo);
    const list = view.list(clock.now());
    expect(list.closeTime).toBe(close);
    // sorted by long potential: the blow-off (chase-blocked) goes to the bottom, though it is the RVOL rank 1
    expect(list.rows.map((x) => x.instrument)).toEqual([`${VENUE}:BBBUSDT`, `${VENUE}:AAAUSDT`]);
    const spike = list.rows[1]!;
    expect(spike).toMatchObject({ label: 'blow_off', labelName: 'Blow-off', rank: 1, mcapUsd: 40e6, shortable: true });
    expect(spike.status).toMatchObject({ kind: 'blocked', longsOnly: true });
    expect(spike.potential.tier).toBe('avoid');
    expect(list.rows[0]!.status).toEqual({ kind: 'watch' });
    expect(list.rows[0]!.potential.score).toBeGreaterThan(spike.potential.score);
    // a coin that left the band is not listed, even with a frame at this close and an event in the last 24 h
    expect(view.list(clock.now(), { inBand: (i) => i !== `${VENUE}:AAAUSDT` }).rows.map((x) => x.instrument)).toEqual([`${VENUE}:BBBUSDT`]);
    const p = view.protection(`${VENUE}:AAAUSDT` as InstrumentId, clock.now(), { shortable: true, depth2PctUsd: 120_000 })!;
    expect(p.chase).toMatchObject({ label: 'Blow-off', until: clock.now() + DAY });
    expect(p.shortStopMin!.toNumber()).toBeCloseTo(1.15 + 0.5 * 0.02, 12);
    // a band member without an event still gets the depth cap; a coin outside the radar gets nothing
    expect(view.protection(`${VENUE}:BBBUSDT` as InstrumentId, clock.now(), { shortable: true, depth2PctUsd: 1 })?.chase).toBeNull();
    expect(view.protection(`${VENUE}:BIGUSDT` as InstrumentId, clock.now(), { shortable: true, depth2PctUsd: 1 })).toBeNull();
    // 24 h later the chase block is over
    clock.set(clock.now() + DAY + 1);
    expect(view.protection(`${VENUE}:AAAUSDT` as InstrumentId, clock.now(), { shortable: true, depth2PctUsd: null })).toBeNull();
  });

  it('a candidate from a paper family shows as Candidate', async () => {
    const { job, venue, clock, repo } = setup();
    await job.refreshBand(venue);
    await job.onClose(venue, '1h', Math.floor(clock.now() / H) * H - 1);
    const rows = new RadarView(repo, undefined as unknown as RadarConfig).list(clock.now(), {
      candidate: (i) => (i.includes('BBB') ? { familyVersion: 'attn_fade@1.0.0', familyStatus: 'paper', signalId: 'sig_1' } : null),
    }).rows;
    expect(rows.find((x) => x.instrument.includes('BBB'))!.status).toEqual({ kind: 'candidate', familyVersion: 'attn_fade@1.0.0', familyStatus: 'paper', signalId: 'sig_1' });
  });
  it('AR-5: Flush reads the collected long liquidations of the hour; a gap (null) stays unknown and does not block it', async () => {
    const run = async (liq: { longUsd: number; shortUsd: number } | null) => {
      const { clock, market, repo, venue } = setup();
      const down: AnalysisEngine = { ...engine, attention: async (r) => {
        const res = await engine.attention!(r);
        return res.features.rvol! > 2 ? { ...res, features: { ...res.features, chg_pct: -12, move_atr: -4 } } : res;
      } };
      const calls: number[][] = [];
      const job = new RadarJob({
        market, repo, engine: down, clock, priceOf: () => 1, listing: () => ({ listingAgeDays: 400, delistNotice: false }), feeRate: () => 0.0005,
        sampleDepth: async (_v, i) => { market.insertDepthSample(i, clock.now(), '1', 4, '60000', '120000'); },
        liquidations: (_i, from, to, t) => { calls.push([from, to, t]); return liq; },
      });
      await job.refreshBand(venue);
      const close = Math.floor(clock.now() / H) * H - 1;
      venue.spikeAt = close + 1 - H;
      // coin OI 5.5M a day ago, 5M now: -9%
      market.insertOi([{ instrument: `${VENUE}:AAAUSDT` as InstrumentId, ts: clock.now() - DAY + 60_000, oiContracts: D(5_500_000), oiUsd: D(5_500_000) }]);
      const r = await job.onClose(venue, '1h', close);
      expect(calls[0]).toEqual([close + 1 - H, close + 1, clock.now()]);
      return r.newEvents[0]!;
    };
    const flushed = await run({ longUsd: 25_000, shortUsd: 1_200 });
    expect(flushed.label).toBe('flush');
    expect([flushed.facts.liq_long_1h_usd, flushed.facts.liq_short_1h_usd]).toEqual([25_000, 1_200]);
    // covered hour with no long liquidations: not a flush
    expect((await run({ longUsd: 0, shortUsd: 0 })).label).toBe('unusual_volume');
    // not covered: unknown, the label does not require it (as before AR-5)
    const unknown = await run(null);
    expect(unknown.label).toBe('flush');
    expect(unknown.facts.liq_long_1h_usd).toBeNull();
  });
});
