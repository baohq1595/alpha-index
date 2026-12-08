// The radar job (AR-3, AR-4): a daily market-cap band per venue, and at each 1h / 1d close the band's bars, open
// interest, funding and book depth, the worker's attention features, floors, rank, labels and events. Everything it
// writes is append-only in market.db. It never trades: suggestions come only from families (Candidate status).
import {
  barOpen, D, DAY_MS, TF_MS, toCanonical,
  type AnalysisEngine, type Clock, type Instrument, type InstrumentId, type Logger, type VenueData,
} from '@alpha/core';
import type { AttentionEventRow, AttentionRepo, MarketRepo } from '@alpha/db';
import { ATTENTION_VERSION, RADAR_CONFIG, RADAR_FEATURES_VERSION, smallCapUniverse, type AttentionLabel, type RadarConfig } from './config.ts';
import {
  excludedAsset, floorFailures, label, nextBand, quantile, roundTripCostBps, trigger, triggerRvol, turnover, type RadarFacts,
} from './rules.ts';
import { createHash } from 'node:crypto';

const H = 3_600_000;
/** 1h bars the job keeps for a member: 20 days for the same-hour baseline plus a margin */
const BARS_1H = 520;
const BARS_1D = 40;

export interface RadarJobOptions {
  market: MarketRepo;
  repo: AttentionRepo;
  engine: AnalysisEngine;
  clock: Clock;
  logger?: Logger;
  config?: RadarConfig;
  /** last mark or trade price for the market-cap job (the server's mark map), else the last stored close */
  priceOf?: (i: InstrumentId) => number | null;
  /** listing age and delisting notice, as the snapshot reads them */
  listing: (inst: Instrument, t: number) => { listingAgeDays: number | null; delistNotice: boolean };
  /** fetch the book and store a depth sample (the server's depth job does the same for the watch list) */
  sampleDepth: (venue: VenueData, i: InstrumentId) => Promise<void>;
  /** taker fee rate for the venue */
  feeRate: (venue: string, t: number) => number;
  /** members fetched in parallel (4) */
  concurrency?: number;
  /**
   * AR-5: long and short liquidations (USD) of an instrument in [from, to), as known at t; null when the collector
   * did not cover the whole window (or does not run), which the Flush label reads as unknown, not zero
   */
  liquidations?: (i: InstrumentId, from: number, to: number, t: number) => { longUsd: number; shortUsd: number } | null;
}

async function forEachLimit<T>(items: T[], n: number, fn: (t: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker));
}

/** One row of the radar list at a close. */
export interface RadarRow {
  instrument: InstrumentId;
  facts: RadarFacts;
  rank: number | null;
  floorFailures: string[];
  event: AttentionEventRow | null;
  costBps: number | null;
}

export interface CloseResult {
  venue: string;
  tf: '1h' | '1d';
  closeTime: number;
  members: number;
  frames: number;
  newEvents: AttentionEventRow[];
  failed: Array<{ instrument: InstrumentId; step: string; error: string }>;
}

const num = (s: string | undefined | null): number | null => (s === undefined || s === null ? null : Number(s));
export const eventId = (instrument: string, tf: string, closeTime: number, version: string) =>
  `att_${createHash('sha256').update(`${instrument}|${tf}|${closeTime}|${version}`).digest('hex').slice(0, 12)}`;

export class RadarJob {
  private readonly c: RadarConfig;
  constructor(private readonly o: RadarJobOptions) {
    this.c = o.config ?? RADAR_CONFIG;
  }

  /** Instruments of a venue the band may hold: trading, not a stablecoin or leveraged token. */
  candidates(venue: string): Instrument[] {
    return this.o.market.instruments(venue).filter((i) => i.status === 'trading' && !excludedAsset(i.canonical, this.c));
  }

  /**
   * Daily: circulating supply x price for every candidate instrument, stored in market_caps, then the band with
   * hysteresis into universe_members (`small_cap@<venue>`). A venue without a supply figure keeps no band.
   */
  async refreshBand(v: VenueData): Promise<{ caps: number; members: number; failed: number }> {
    const now = this.o.clock.now();
    if (!v.circulatingSupply) return { caps: 0, members: 0, failed: 0 };
    const day = barOpen('1d', now);
    const caps = new Map<string, number | null>();
    let failed = 0;
    for (const inst of this.candidates(v.venue)) {
      const stored = this.o.repo.marketCapAt(inst.id, now, DAY_MS);
      if (stored && stored.asOf >= day) {
        caps.set(inst.id, Number(stored.mcapUsd));
        continue;
      }
      try {
        const s = await v.circulatingSupply(inst.id);
        const price = this.o.priceOf?.(inst.id) ?? num(this.o.market.lastCandles(inst.id, '1h', 1, now).at(-1)?.close.toString());
        if (!s || price === null || !(price > 0)) {
          caps.set(inst.id, null);
          continue;
        }
        const mcap = s.supply.mul(price);
        this.o.repo.insertMarketCaps([{ instrument: inst.id, asOf: day, supply: toCanonical(s.supply), price: toCanonical(D(price)), mcapUsd: toCanonical(mcap.toDecimalPlaces(2)), source: s.source }], now);
        caps.set(inst.id, mcap.toNumber());
      } catch (err) {
        failed++;
        this.o.logger?.warn({ instrument: inst.id, err: (err as Error).message }, 'radar: supply');
        // keep yesterday's figure for an instrument whose call failed today, so one bad call does not drop it
        const old = this.o.repo.marketCapAt(inst.id, now, this.c.band.capMaxAgeMs);
        caps.set(inst.id, old ? Number(old.mcapUsd) : null);
      }
    }
    const universe = smallCapUniverse(v.venue);
    const current = new Set<string>(this.o.market.universeAt(universe, now));
    const members = nextBand(current, caps, this.c) as InstrumentId[];
    this.o.market.setUniverse(universe, members, now);
    return { caps: caps.size, members: members.length, failed };
  }

  members(venue: string, t: number): Instrument[] {
    const ids = this.o.market.universeAt(smallCapUniverse(venue), t);
    return ids.map((i) => this.o.market.instrument(i)).filter((i): i is Instrument => !!i && i.status === 'trading');
  }

  /** At a close of tf: fetch, compute, store. `closeTime` is the close being processed (its last ms). */
  async onClose(v: VenueData, tf: '1h' | '1d', closeTime: number): Promise<CloseResult> {
    const now = this.o.clock.now();
    const members = this.members(v.venue, now);
    const res: CloseResult = { venue: v.venue, tf, closeTime, members: members.length, frames: 0, newEvents: [], failed: [] };
    if (!this.o.engine.attention || !members.length) return res;
    const perp = members[0]!.market === 'perp';
    const facts: RadarFacts[] = [];
    const synced = new Set<InstrumentId>();
    // one call for every mark price instead of one per member (the OI row's USD value needs it)
    const marks = tf === '1h' && perp && v.markPrices ? await v.markPrices().catch(() => undefined) : undefined;
    // books to renew this close: every member without one, plus the oldest stale ones up to a share of the band
    const ages = members.map((m) => [m.id, this.depthAge(m.id, now)] as const);
    const renew = new Set<InstrumentId>(ages.filter(([, a]) => a === Infinity).map(([i]) => i));
    ages.filter(([, a]) => a !== Infinity && a > this.c.floors.depthRefreshMs).sort((a, b) => b[1] - a[1])
      .slice(0, Math.ceil(members.length * this.c.floors.depthRefreshShare)).forEach(([i]) => renew.add(i));
    // network first, a few members at a time (the venue's limiter paces the weight), then the worker one by one
    await forEachLimit(members, this.o.concurrency ?? 4, async (inst) => {
      const fail = (step: string, err: unknown) => res.failed.push({ instrument: inst.id, step, error: (err as Error).message });
      try {
        await this.syncBars(v, inst.id, tf, closeTime);
        synced.add(inst.id);
      } catch (err) { fail('candles', err); return; }
      if (tf !== '1h') return;
      if (perp) {
        try {
          this.o.market.insertOi([await v.openInterest(inst.id, marks?.get(inst.id))]);
          // no sample of our own from a day ago (new to the band, or a fresh database): take the venue's hourly history
          const dayAgo = this.o.market.oiAt(inst.id, now - DAY_MS + 15 * 60_000);
          if ((!dayAgo || dayAgo.ts < now - DAY_MS - H) && v.openInterestHistory) this.o.market.insertOi(await v.openInterestHistory(inst.id, 26));
          // funding settles every 1-8 h: ask only once the next settlement after the stored one has passed
          const lastF = this.o.market.funding(inst.id, now - 3 * DAY_MS, now).at(-1);
          if (!lastF || lastF.fundingTime + lastF.intervalH * H <= now) {
            this.o.market.insertFunding(await v.funding(inst.id, (lastF?.fundingTime ?? now - 3 * DAY_MS) + 1, now), now);
          }
        } catch (err) { fail('derivatives', err); }
      }
      if (renew.has(inst.id)) {
        try { await this.o.sampleDepth(v, inst.id); } catch (err) { fail('depth', err); }
      }
    });
    for (const inst of members) {
      if (!synced.has(inst.id)) continue;
      try {
        const f = await this.facts(inst, tf, closeTime, perp, v.venue);
        if (f) facts.push(f);
      } catch (err) { res.failed.push({ instrument: inst.id, step: 'features', error: (err as Error).message }); }
    }
    // a member that fires gets a fresh book before its event is written (quiet members keep a sample up to 4 h old)
    if (tf === '1h') {
      const firing = facts.map((f, k) => [f, k] as const)
        .filter(([f]) => floorFailures(f, this.c).length === 0 && trigger(f, this.c) && this.depthAge(f.instrument as InstrumentId, now) > this.c.floors.eventDepthMaxAgeMs);
      await forEachLimit(firing, this.o.concurrency ?? 4, async ([f, k]) => {
        try {
          await this.o.sampleDepth(v, f.instrument as InstrumentId);
          const inst = members.find((m) => m.id === f.instrument)!;
          facts[k] = (await this.facts(inst, tf, closeTime, perp, v.venue)) ?? f;
        } catch (err) { res.failed.push({ instrument: f.instrument as InstrumentId, step: 'depth', error: (err as Error).message }); }
      });
    }
    // band-wide: turnover quintile and rank among coins that pass the floors
    const passing = facts.filter((f) => floorFailures(f, this.c).length === 0);
    const q80 = quantile(passing.map(turnover).filter((x): x is number => x !== null), this.c.labels.newListing.turnoverQuantile);
    for (const f of facts) {
      const failures = floorFailures(f, this.c);
      const tr = turnover(f);
      const cost = roundTripCostBps(f);
      const features = { ...f.features, mcap_usd: f.mcapUsd, oi_chg_24h_pct: f.oiChgPct24h, oi_usd: f.oiUsd, funding_8h: f.funding8h,
        spread_bps: f.spreadBps, depth2_usd: f.depth2PctUsd, turnover_mcap: tr, cost_bps: cost, floors_ok: failures.length ? 0 : 1,
        listing_age_days: f.listingAgeDays, high: f.high ?? null, liq_long_1h_usd: f.liqLong1hUsd, liq_short_1h_usd: f.liqShort1hUsd ?? null };
      // final_at = when the radar knew it: the run just after the close (OI, funding and depth are sampled then)
      if (this.o.repo.insertFrame({ instrument: f.instrument as InstrumentId, tf, closeTime, version: RADAR_FEATURES_VERSION, features, finalAt: now })) res.frames++;
      const trig = failures.length ? null : trigger(f, this.c);
      if (!trig) continue;
      const lab: AttentionLabel = label(f, q80 !== null && tr !== null && tr >= q80, this.c);
      const e: AttentionEventRow = {
        id: eventId(f.instrument, tf, closeTime, ATTENTION_VERSION), instrument: f.instrument as InstrumentId, tf, closeTime, version: ATTENTION_VERSION,
        label: lab, trigger: trig, facts: { ...features, rvol_trigger: triggerRvol(f), shortable: f.shortable }, finalAt: now,
      };
      if (this.o.repo.insertEvent(e)) res.newEvents.push(e);
    }
    return res;
  }

  private depthAge(i: InstrumentId, now: number): number {
    const d = this.o.market.depthAt(i, now);
    return d ? now - d.ts : Infinity;
  }

  private async syncBars(v: VenueData, i: InstrumentId, tf: '1h' | '1d', closeTime: number): Promise<void> {
    const lastOpen = closeTime + 1 - TF_MS[tf];
    const range = this.o.market.candleRange(i, tf);
    const from = range ? range.last : lastOpen - ((tf === '1h' ? BARS_1H : BARS_1D) - 1) * TF_MS[tf];
    if (range && range.last >= lastOpen) return;
    const cs = await v.candles(i, tf, from, lastOpen);
    this.o.market.insertCandles(cs, this.o.clock.now());
  }

  /** Facts for one member at a close; null when its last stored bar is not the close (no trading, or a gap). */
  private async facts(inst: Instrument, tf: '1h' | '1d', closeTime: number, shortable: boolean, venue: string): Promise<RadarFacts | null> {
    const bars = this.o.market.lastCandles(inst.id, tf, tf === '1h' ? BARS_1H : BARS_1D, closeTime, this.o.clock.now());
    const last = bars.at(-1);
    if (!last || last.closeTime !== closeTime) return null;
    const r = await this.o.engine.attention!({ instrument: inst.id, tf, version: RADAR_FEATURES_VERSION, bars });
    const m = this.o.market;
    const now = this.o.clock.now();
    // samples taken by this run (just after the close) and the one about 24 h before it; a coin new to the band has
    // no change until it has been sampled for a day
    const oi = shortable ? m.oiAt(inst.id, now) : undefined;
    const oiNow = oi && oi.ts >= closeTime - H ? oi : undefined;
    const prior = oiNow ? m.oiAt(inst.id, oiNow.ts - DAY_MS + 15 * 60_000) : undefined;
    const oiThen = prior && prior.ts >= oiNow!.ts - DAY_MS - H ? prior : undefined;
    const oiChg = oiNow && oiThen && oiThen.oiContracts.gt(0) ? oiNow.oiContracts.div(oiThen.oiContracts).minus(1).mul(100).toNumber() : null;
    const fundingRow = shortable ? m.funding(inst.id, closeTime - 3 * DAY_MS, now).at(-1) : undefined;
    const depth = m.depthAt(inst.id, now);
    const depthOk = depth && now - depth.ts <= this.c.floors.depthMaxAgeMs;
    const cap = this.o.repo.marketCapAt(inst.id, now, this.c.band.capMaxAgeMs);
    const lst = this.o.listing(inst, closeTime);
    // liquidations in the hour before the close (plan §2 liq_1h), on 1d closes too
    const liq = shortable ? this.o.liquidations?.(inst.id, closeTime + 1 - H, closeTime + 1, now) ?? null : null;
    return {
      instrument: inst.id, canonical: inst.canonical, tf, closeTime, features: r.features, shortable, isAlpha: false,
      mcapUsd: cap ? Number(cap.mcapUsd) : null, oiChgPct24h: oiChg, oiUsd: oiNow ? oiNow.oiUsd.toNumber() : null,
      funding8h: fundingRow ? fundingRow.rate.toNumber() * (8 / fundingRow.intervalH) : null,
      liqLong1hUsd: liq ? liq.longUsd : null, liqShort1hUsd: liq ? liq.shortUsd : null,
      listingAgeDays: lst.listingAgeDays, delistNotice: lst.delistNotice,
      spreadBps: depthOk ? depth.spreadBps : null, depth2PctUsd: depthOk ? Number(depth.depth2PctUsd) : null,
      feeRate: this.o.feeRate(venue, closeTime), high: last.high.toNumber(),
    };
  }
}
