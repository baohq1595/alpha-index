import { createHash } from 'node:crypto';
import {
  D, DAY_MS, TF_MS, toCanonical,
  type AnalysisFrame, type Block, type Candle, type ContextBlockKind, type FundingRow, type Instrument, type InstrumentId, type LsRow, type OiRow,
  type StructureEvent, type Tf, type VenueCapabilities, type VenueId,
} from '@alpha/core';
import { tx, type Db } from './sqlite.ts';

type Row = Record<string, unknown>;
const s = (v: unknown) => v as string;
const n = (v: unknown) => v as number;
const optDec = (v: unknown) => (v === null || v === undefined ? undefined : D(s(v)));

function rowToInstrument(r: Row): Instrument {
  return {
    id: s(r.id) as InstrumentId, venue: s(r.venue), venueSymbol: s(r.venue_symbol), market: s(r.market) as Instrument['market'],
    canonical: s(r.canonical), base: s(r.base), quote: s(r.quote), settle: s(r.settle), status: s(r.status) as Instrument['status'],
    tickSize: D(s(r.tick_size)), stepSize: D(s(r.step_size)), minNotional: D(s(r.min_notional)),
    maxLeverage: n(r.max_leverage ?? 1),
    ...(r.onboard_at != null ? { onboardAt: n(r.onboard_at) } : {}),
    ...(r.max_sig_figs != null ? { priceRule: { maxSigFigs: n(r.max_sig_figs), maxDecimals: n(r.max_price_decimals) } } : {}),
  };
}

export function rowToCandle(r: Row): Candle {
  return {
    instrument: s(r.instrument_id) as InstrumentId,
    tf: s(r.tf) as Tf,
    openTime: n(r.open_time),
    closeTime: n(r.close_time),
    open: D(s(r.open)), high: D(s(r.high)), low: D(s(r.low)), close: D(s(r.close)),
    volume: D(s(r.volume)), quoteVolume: D(s(r.quote_volume)),
    ...(r.taker_buy_quote != null ? { takerBuyQuote: D(s(r.taker_buy_quote)) } : {}),
    ...(r.trades != null ? { trades: n(r.trades) } : {}),
  };
}

const candleKey = (c: Candle) =>
  [c.open, c.high, c.low, c.close, c.volume, c.quoteVolume, c.takerBuyQuote ?? ''].map((x) => (x === '' ? '' : toCanonical(x))).join('|');

export function frameHash(values: Record<string, number | null>, structure: string): string {
  const sorted = Object.fromEntries(Object.keys(values).sort().map((k) => [k, values[k]]));
  return createHash('sha256').update(JSON.stringify(sorted) + '|' + structure).digest('hex');
}

/** JSON with object keys sorted at every depth, so equal payloads compare equal as text. */
export function stableJson(v: unknown): string {
  const norm = (x: unknown): unknown =>
    Array.isArray(x) ? x.map(norm)
      : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, norm((x as Record<string, unknown>)[k])]))
        : x;
  return JSON.stringify(norm(v));
}

/** market.db access. Market data is append-only: corrections insert a new row with a later ingested_at. */
export type UnlockKind = 'team' | 'investor' | 'other';

/** The last state seen of one Alpha token (WP-35); `spotSymbol` / `perpSymbol` set once a spot or perp market matches. */
export interface AlphaTokenRow {
  alphaId: string;
  instrument: InstrumentId;
  symbol: string;
  name: string;
  chain: string;
  contract: string | null;
  listedAt: number | null;
  live: boolean;
  onCex: boolean;
  stock: boolean;
  spotSymbol: string | null;
  perpSymbol: string | null;
  liquidityUsd: string | null;
  holders: number | null;
  firstSeen: number;
  updatedAt: number;
}

export class MarketRepo {
  constructor(readonly db: Db) {}

  upsertVenue(id: VenueId, adapter: string, caps: VenueCapabilities | Record<string, unknown>, now: number): void {
    this.db
      .prepare(`INSERT INTO venues (id, adapter, capabilities_json, enabled, updated_at) VALUES (?,?,?,1,?)
                ON CONFLICT(id) DO UPDATE SET adapter=excluded.adapter, capabilities_json=excluded.capabilities_json, updated_at=excluded.updated_at`)
      .run(id, adapter, JSON.stringify(caps), now);
  }

  /** Upsert instruments; returns ids whose status changed (for the listings diff). */
  upsertInstruments(items: Instrument[], now: number): { added: InstrumentId[]; statusChanged: Array<{ id: InstrumentId; from: string; to: string }> } {
    const get = this.db.prepare('SELECT status FROM instruments WHERE id = ?');
    const up = this.db.prepare(`INSERT INTO instruments (id, venue, venue_symbol, market, canonical, base, quote, settle, status,
        tick_size, step_size, min_notional, max_sig_figs, max_price_decimals, max_leverage, onboard_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET status=excluded.status, tick_size=excluded.tick_size, step_size=excluded.step_size,
        min_notional=excluded.min_notional, max_leverage=excluded.max_leverage, canonical=excluded.canonical,
        onboard_at=coalesce(instruments.onboard_at, excluded.onboard_at), updated_at=excluded.updated_at`);
    const added: InstrumentId[] = [];
    const statusChanged: Array<{ id: InstrumentId; from: string; to: string }> = [];
    tx(this.db, () => {
      for (const i of items) {
        const prev = get.get(i.id) as { status: string } | undefined;
        if (!prev) added.push(i.id);
        else if (prev.status !== i.status) statusChanged.push({ id: i.id, from: prev.status, to: i.status });
        up.run(i.id, i.venue, i.venueSymbol, i.market, i.canonical, i.base, i.quote, i.settle, i.status,
          toCanonical(i.tickSize), toCanonical(i.stepSize), toCanonical(i.minNotional),
          i.priceRule?.maxSigFigs ?? null, i.priceRule?.maxDecimals ?? null, i.maxLeverage, i.onboardAt ?? null, now);
      }
    });
    return { added, statusChanged };
  }

  instruments(venue?: VenueId): Instrument[] {
    const rows = (venue
      ? this.db.prepare('SELECT * FROM instruments WHERE venue = ? ORDER BY id').all(venue)
      : this.db.prepare('SELECT * FROM instruments ORDER BY id').all()) as Row[];
    return rows.map(rowToInstrument);
  }

  instrument(id: InstrumentId): Instrument | undefined {
    const r = this.db.prepare('SELECT * FROM instruments WHERE id = ?').get(id) as Row | undefined;
    return r ? rowToInstrument(r) : undefined;
  }

  /** Append closed candles. A bar already stored with identical values is skipped; a changed bar appends a correction row. */
  insertCandles(candles: Candle[], ingestedAt: number): number {
    const latest = this.db.prepare(
      'SELECT * FROM candles WHERE instrument_id=? AND tf=? AND open_time=? ORDER BY ingested_at DESC LIMIT 1');
    const ins = this.db.prepare(`INSERT OR IGNORE INTO candles (instrument_id, tf, open_time, close_time, open, high, low, close,
      volume, quote_volume, taker_buy_quote, trades, ingested_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    let written = 0;
    tx(this.db, () => {
      for (const c of candles) {
        const prev = latest.get(c.instrument, c.tf, c.openTime) as Row | undefined;
        if (prev && candleKey(rowToCandle(prev)) === candleKey(c)) continue;
        ins.run(c.instrument, c.tf, c.openTime, c.closeTime, toCanonical(c.open), toCanonical(c.high), toCanonical(c.low),
          toCanonical(c.close), toCanonical(c.volume), toCanonical(c.quoteVolume),
          c.takerBuyQuote ? toCanonical(c.takerBuyQuote) : null, c.trades ?? null, ingestedAt);
        written++;
      }
    });
    return written;
  }

  /**
   * Point-in-time candles: closeTime in [fromClose, toClose], each bar's latest row with ingested_at <= asOf.
   * Ordered oldest first.
   */
  candles(instrument: InstrumentId, tf: Tf, fromClose: number, toClose: number, asOf = Number.MAX_SAFE_INTEGER): Candle[] {
    const rows = this.db
      .prepare(`SELECT c.* FROM candles c
        JOIN (SELECT open_time, max(ingested_at) AS ia FROM candles
              WHERE instrument_id=? AND tf=? AND close_time BETWEEN ? AND ? AND ingested_at <= ? GROUP BY open_time) l
        ON c.open_time = l.open_time AND c.ingested_at = l.ia
        WHERE c.instrument_id=? AND c.tf=? ORDER BY c.open_time`)
      .all(instrument, tf, fromClose, toClose, asOf, instrument, tf) as Row[];
    return rows.map(rowToCandle);
  }

  /** The last n closed bars with closeTime <= t (the analysis window). */
  lastCandles(instrument: InstrumentId, tf: Tf, n_: number, t: number, asOf = t): Candle[] {
    // The GROUP BY reads every bar up to t, so first look only at a recent window (2x the bars asked for, at least
    // two days); a gap or a symbol that stopped trading leaves it short, and then the whole history is read.
    const recent = this.lastCandlesFrom(instrument, tf, n_, t, asOf, t - Math.max(2 * n_ * TF_MS[tf], 2 * DAY_MS));
    return recent.length >= n_ ? recent : this.lastCandlesFrom(instrument, tf, n_, t, asOf, -Infinity);
  }

  private lastCandlesFrom(instrument: InstrumentId, tf: Tf, n_: number, t: number, asOf: number, after: number): Candle[] {
    const rows = this.db
      .prepare(`SELECT c.* FROM candles c
        JOIN (SELECT open_time, max(ingested_at) AS ia FROM candles
              WHERE instrument_id=? AND tf=? AND close_time <= ? AND close_time > ? AND ingested_at <= ? GROUP BY open_time
              ORDER BY open_time DESC LIMIT ?) l
        ON c.open_time = l.open_time AND c.ingested_at = l.ia
        WHERE c.instrument_id=? AND c.tf=? ORDER BY c.open_time`)
      .all(instrument, tf, t, Number.isFinite(after) ? after : Number.MIN_SAFE_INTEGER, asOf, n_, instrument, tf) as Row[];
    return rows.map(rowToCandle);
  }

  candleRange(instrument: InstrumentId, tf: Tf): { first: number; last: number; count: number } | null {
    const r = this.db
      .prepare('SELECT min(open_time) f, max(open_time) l, count(DISTINCT open_time) c FROM candles WHERE instrument_id=? AND tf=?')
      .get(instrument, tf) as { f: number | null; l: number | null; c: number };
    return r.f == null ? null : { first: r.f, last: n(r.l), count: r.c };
  }

  /** Distinct bars with openTime in [fromOpen, toOpen] (corrections count once). */
  countCandles(instrument: InstrumentId, tf: Tf, fromOpen: number, toOpen: number): number {
    return n((this.db.prepare('SELECT count(DISTINCT open_time) c FROM candles WHERE instrument_id=? AND tf=? AND open_time BETWEEN ? AND ?')
      .get(instrument, tf, fromOpen, toOpen) as Row).c);
  }

  /**
   * closeTime of the last bar with volume, on the finest timeframe stored (a daily bar closes at midnight after a
   * morning delist, so the smallest of the per-timeframe maxima bounds the delist time best); null without traded bars.
   */
  lastTradedClose(instrument: InstrumentId): number | null {
    const r = this.db.prepare(`SELECT min(m) m FROM (SELECT max(close_time) m FROM candles WHERE instrument_id=? AND volume != '0' GROUP BY tf)`)
      .get(instrument) as { m: number | null };
    return r.m ?? null;
  }

  insertFunding(rows: FundingRow[], ingestedAt: number): void {
    const ins = this.db.prepare(`INSERT OR IGNORE INTO funding_rates (instrument_id, funding_time, rate, mark_price, interval_h, ingested_at)
      VALUES (?,?,?,?,?,?)`);
    tx(this.db, () => {
      for (const f of rows)
        ins.run(f.instrument, f.fundingTime, toCanonical(f.rate), f.markPrice ? toCanonical(f.markPrice) : null, f.intervalH, ingestedAt);
    });
  }

  /** The last stored funding time, or null when none is stored. */
  lastFundingTime(instrument: InstrumentId): number | null {
    return (this.db.prepare('SELECT max(funding_time) m FROM funding_rates WHERE instrument_id=?').get(instrument) as { m: number | null }).m ?? null;
  }

  funding(instrument: InstrumentId, from: number, to: number): FundingRow[] {
    return (this.db.prepare('SELECT * FROM funding_rates WHERE instrument_id=? AND funding_time BETWEEN ? AND ? ORDER BY funding_time')
      .all(instrument, from, to) as Row[]).map((r) => ({
      instrument: s(r.instrument_id) as InstrumentId, fundingTime: n(r.funding_time), rate: D(s(r.rate)),
      ...(r.mark_price != null ? { markPrice: D(s(r.mark_price)) } : {}), intervalH: n(r.interval_h),
    }));
  }

  insertOi(rows: OiRow[]): void {
    const ins = this.db.prepare('INSERT OR IGNORE INTO open_interest (instrument_id, ts, oi_contracts, oi_usd) VALUES (?,?,?,?)');
    tx(this.db, () => { for (const o of rows) ins.run(o.instrument, o.ts, toCanonical(o.oiContracts), toCanonical(o.oiUsd)); });
  }

  oiAt(instrument: InstrumentId, t: number): OiRow | undefined {
    const r = this.db.prepare('SELECT * FROM open_interest WHERE instrument_id=? AND ts<=? ORDER BY ts DESC LIMIT 1').get(instrument, t) as Row | undefined;
    return r && { instrument, ts: n(r.ts), oiContracts: D(s(r.oi_contracts)), oiUsd: D(s(r.oi_usd)) };
  }

  insertLongShort(rows: LsRow[]): void {
    const ins = this.db.prepare('INSERT OR IGNORE INTO long_short_ratio (instrument_id, ts, ratio) VALUES (?,?,?)');
    tx(this.db, () => { for (const r of rows) ins.run(r.instrument, r.ts, r.ratio); });
  }

  /** Timestamp of the newest stored long/short sample, if any. */
  lastLongShortTs(instrument: InstrumentId): number | undefined {
    const r = this.db.prepare('SELECT MAX(ts) AS ts FROM long_short_ratio WHERE instrument_id=?').get(instrument) as { ts: number | null };
    return r.ts ?? undefined;
  }

  /**
   * Daily means of the long/short ratio for UTC days whose start is in [fromDay, t], reading samples with ts <= t:
   * per hour the last sample, then the mean of those hourly values per day (the evaluation's definition, report §14).
   * `day` is the day's start (UTC ms), oldest first; `last` the newest sample's ts in that day.
   */
  longShortDaily(instrument: InstrumentId, fromDay: number, t: number): Array<{ day: number; mean: number; hours: number; last: number }> {
    // SQLite: with MAX(ts) in the select, the bare `ratio` comes from the row holding that maximum (the hour's last sample)
    const rows = this.db.prepare(`SELECT h / 24 AS d, AVG(ratio) AS mean, COUNT(*) AS hours, MAX(mts) AS last FROM (
        SELECT ts / 3600000 AS h, ratio, MAX(ts) AS mts FROM long_short_ratio WHERE instrument_id=? AND ts>=? AND ts<=? GROUP BY h
      ) GROUP BY d ORDER BY d`).all(instrument, fromDay, t) as Array<{ d: number; mean: number; hours: number; last: number }>;
    return rows.map((r) => ({ day: r.d * 86_400_000, mean: r.mean, hours: r.hours, last: r.last }));
  }

  /** `capped`: the fetched book did not reach that band, so its value is a lower bound (market 0009). */
  insertDepthSample(instrument: InstrumentId, ts: number, mid: string, spreadBps: number, d1: string, d2: string, capped: { d1?: boolean; d2?: boolean } = {}): void {
    this.db.prepare(`INSERT OR IGNORE INTO depth_samples (instrument_id, ts, mid, spread_bps, depth_1pct_usd, depth_2pct_usd, depth_1pct_capped, depth_2pct_capped)
      VALUES (?,?,?,?,?,?,?,?)`).run(instrument, ts, mid, spreadBps, d1, d2, capped.d1 ? 1 : 0, capped.d2 ? 1 : 0);
  }

  depthAt(instrument: InstrumentId, t: number): {
    ts: number; mid: string; spreadBps: number; depth1PctUsd: string; depth2PctUsd: string; depth1PctCapped: boolean; depth2PctCapped: boolean;
  } | undefined {
    const r = this.db.prepare('SELECT * FROM depth_samples WHERE instrument_id=? AND ts<=? ORDER BY ts DESC LIMIT 1').get(instrument, t) as Row | undefined;
    return r && {
      ts: n(r.ts), mid: s(r.mid), spreadBps: n(r.spread_bps), depth1PctUsd: s(r.depth_1pct_usd), depth2PctUsd: s(r.depth_2pct_usd),
      depth1PctCapped: r.depth_1pct_capped === 1, depth2PctCapped: r.depth_2pct_capped === 1,
    };
  }

  addListing(instrument: InstrumentId, event: 'listed' | 'delist_notice' | 'delisted' | 'alpha_to_spot' | 'alpha_to_perp', eventAt: number, source: string, announcedAt?: number, url?: string): void {
    this.db.prepare('INSERT OR IGNORE INTO listings (instrument_id, event, event_at, announced_at, source, source_url) VALUES (?,?,?,?,?,?)')
      .run(instrument, event, eventAt, announcedAt ?? null, source, url ?? null);
  }

  listingEvents(instrument: InstrumentId, t: number): Array<{ event: string; eventAt: number }> {
    return (this.db.prepare('SELECT event, event_at FROM listings WHERE instrument_id=? AND coalesce(announced_at, event_at) <= ? ORDER BY event_at')
      .all(instrument, t) as Row[]).map((r) => ({ event: s(r.event), eventAt: n(r.event_at) }));
  }

  /** Unlock schedule rows (WP-15). Idempotent per coin, time, kind and source; returns how many were new. */
  insertUnlocks(rows: ReadonlyArray<{ canonical: string; unlockAt: number; pctSupply: number; kind: UnlockKind; source: string }>, ingestedAt: number): number {
    const st = this.db.prepare('INSERT OR IGNORE INTO unlocks (canonical, unlock_at, pct_supply, kind, source, ingested_at) VALUES (?,?,?,?,?,?)');
    let n = 0;
    tx(this.db, () => {
      for (const r of rows) n += Number(st.run(r.canonical.toUpperCase(), r.unlockAt, r.pctSupply, r.kind, r.source, ingestedAt).changes);
    });
    return n;
  }

  /**
   * Unlocks of a coin in (from, to], soonest first. Vesting schedules are public long before they unlock, so a
   * schedule imported today counts for earlier t too (ingested_at is not a visibility filter here).
   */
  unlocks(canonical: string, from: number, to: number): Array<{ unlockAt: number; pctSupply: number; kind: UnlockKind; source: string }> {
    return (this.db.prepare('SELECT unlock_at, pct_supply, kind, source FROM unlocks WHERE canonical=? AND unlock_at>? AND unlock_at<=? ORDER BY unlock_at, kind')
      .all(canonical.toUpperCase(), from, to) as Row[]).map((r) => ({ unlockAt: n(r.unlock_at), pctSupply: Number(r.pct_supply), kind: s(r.kind) as UnlockKind, source: s(r.source) }));
  }

  /** Whether any unlock schedule is stored for a coin: without one, "no unlock in 30 days" is unknown, not none. */
  hasUnlockSchedule(canonical: string): boolean {
    return this.db.prepare('SELECT 1 FROM unlocks WHERE canonical=? LIMIT 1').get(canonical.toUpperCase()) !== undefined;
  }

  // ---- context blocks (WP-39) ----
  /**
   * Store one source's block. Idempotent on (source, block, canonical, as_of): the same payload again adds nothing
   * ('same'). A different payload for a stored as_of is not stored either ('revised'): the first-seen value stays, so
   * a point-in-time read never changes after the fact. Market-wide blocks use canonical MARKET_WIDE.
   */
  insertContextBlock(r: { source: string; block: ContextBlockKind; canonical: string; asOf: number; payload: object }, ingestedAt: number): 'new' | 'same' | 'revised' {
    const json = stableJson(r.payload);
    const canonical = r.canonical.toUpperCase();
    const res = this.db.prepare('INSERT OR IGNORE INTO context_blocks (source, block, canonical, as_of, payload_json, ingested_at) VALUES (?,?,?,?,?,?)')
      .run(r.source, r.block, canonical, r.asOf, json, ingestedAt);
    if (Number(res.changes) > 0) return 'new';
    const prev = this.db.prepare('SELECT payload_json FROM context_blocks WHERE source=? AND block=? AND canonical=? AND as_of=?')
      .get(r.source, r.block, canonical, r.asOf) as { payload_json: string };
    return prev.payload_json === json ? 'same' : 'revised';
  }

  /**
   * A source's newest block known at t: ingested_at <= t (a backtest at t never sees a block fetched later) and
   * as_of <= t. Stale when older than maxAgeMs at t. The payload is returned unvalidated; the reader parses it with
   * the block kind's schema.
   */
  contextBlockAt(source: string, block: ContextBlockKind, canonical: string, t: number, maxAgeMs: number): Block<Record<string, unknown>> | undefined {
    const r = this.db.prepare(`SELECT as_of, payload_json FROM context_blocks WHERE source=? AND block=? AND canonical=? AND ingested_at<=? AND as_of<=?
        ORDER BY as_of DESC LIMIT 1`).get(source, block, canonical.toUpperCase(), t, t) as Row | undefined;
    if (!r) return undefined;
    const asOf = n(r.as_of);
    return { ...(JSON.parse(s(r.payload_json)) as Record<string, unknown>), asOf, src: source, stale: t - asOf > maxAgeMs };
  }

  /** Every block of one kind ingested in [from, to), oldest first (the news reader's input; WP-23). */
  contextBlocksIngested(block: ContextBlockKind, from: number, to: number): { source: string; canonical: string; asOf: number; ingestedAt: number; payload: Record<string, unknown> }[] {
    return (this.db.prepare('SELECT source, canonical, as_of, ingested_at, payload_json FROM context_blocks WHERE block=? AND ingested_at>=? AND ingested_at<? ORDER BY ingested_at, as_of')
      .all(block, from, to) as Row[]).map((r) => ({ source: s(r.source), canonical: s(r.canonical), asOf: n(r.as_of), ingestedAt: n(r.ingested_at), payload: JSON.parse(s(r.payload_json)) as Record<string, unknown> }));
  }

  /** Replace the open membership set of a universe at time t; members leaving get valid_to = t. */
  setUniverse(universe: string, members: InstrumentId[], t: number): void {
    const open = new Set((this.db.prepare('SELECT instrument_id FROM universe_members WHERE universe=? AND valid_to IS NULL').all(universe) as Row[]).map((r) => s(r.instrument_id)));
    const next = new Set<string>(members);
    tx(this.db, () => {
      for (const id of open) if (!next.has(id))
        this.db.prepare('UPDATE universe_members SET valid_to=? WHERE universe=? AND instrument_id=? AND valid_to IS NULL').run(t, universe, id);
      for (const id of next) if (!open.has(id))
        this.db.prepare('INSERT INTO universe_members (universe, instrument_id, valid_from) VALUES (?,?,?)').run(universe, id, t);
    });
  }

  /**
   * Forget membership from t on: rows that start at or after t go, rows closed at or after t reopen. Universes are
   * derived data, so a rebuild resets the window and recomputes it.
   */
  resetUniverseFrom(universe: string, t: number): void {
    tx(this.db, () => {
      this.db.prepare('DELETE FROM universe_members WHERE universe=? AND valid_from>=?').run(universe, t);
      this.db.prepare('UPDATE universe_members SET valid_to=NULL WHERE universe=? AND valid_to>=?').run(universe, t);
    });
  }

  /** Every instrument that was ever a member, with the start of its first membership, by id. */
  universeHistory(universe: string): Array<{ instrument: InstrumentId; firstFrom: number }> {
    return (this.db.prepare('SELECT instrument_id, min(valid_from) first FROM universe_members WHERE universe=? GROUP BY instrument_id ORDER BY instrument_id')
      .all(universe) as Row[]).map((r) => ({ instrument: s(r.instrument_id) as InstrumentId, firstFrom: n(r.first) }));
  }

  /** Point-in-time universe: members valid at t, including ones later delisted. */
  universeAt(universe: string, t: number): InstrumentId[] {
    return (this.db.prepare(`SELECT instrument_id FROM universe_members WHERE universe=? AND valid_from<=? AND (valid_to IS NULL OR valid_to>?) ORDER BY instrument_id`)
      .all(universe, t, t) as Row[]).map((r) => s(r.instrument_id) as InstrumentId);
  }

  /** Every universe with its members valid at t and the start of their current membership. */
  universesAt(t: number): Array<{ name: string; members: Array<{ instrument: InstrumentId; validFrom: number }> }> {
    const rows = this.db.prepare(`SELECT universe, instrument_id, valid_from FROM universe_members
      WHERE valid_from<=? AND (valid_to IS NULL OR valid_to>?) ORDER BY universe, instrument_id`).all(t, t) as Row[];
    const out = new Map<string, Array<{ instrument: InstrumentId; validFrom: number }>>();
    for (const r of rows) {
      const list = out.get(s(r.universe)) ?? [];
      list.push({ instrument: s(r.instrument_id) as InstrumentId, validFrom: n(r.valid_from) });
      out.set(s(r.universe), list);
    }
    return [...out].map(([name, members]) => ({ name, members }));
  }

  // ---- analysis (0002) ----
  putAnalysisVersion(version: string, spec: unknown, adapters: unknown, now: number): void {
    this.db.prepare('INSERT OR IGNORE INTO analysis_versions (version, spec_json, adapters_json, created_at) VALUES (?,?,?,?)')
      .run(version, JSON.stringify(spec), JSON.stringify(adapters), now);
  }

  analysisVersion(version: string): { spec: unknown; adapters: Record<string, string> } | undefined {
    const r = this.db.prepare('SELECT * FROM analysis_versions WHERE version=?').get(version) as Row | undefined;
    return r && { spec: JSON.parse(s(r.spec_json)), adapters: JSON.parse(s(r.adapters_json)) };
  }

  /** Store a frame. Re-computing the same bar must give the same hash (determinism check). */
  /**
   * Store a frame. Re-computing the same bar must give the same hash (determinism check). `patterns` (WP-51) are the
   * CDL* names the worker reported for the bar; a frame stored before migration 0004 gets them on its next recompute.
   */
  putFrame(f: AnalysisFrame, now: number, patterns?: readonly string[]): { hash: string; mismatch: boolean } {
    const hash = frameHash(f.values, f.structure);
    const prev = this.db.prepare('SELECT frame_hash, patterns_json FROM ta_frames WHERE instrument_id=? AND tf=? AND close_time=? AND version=?')
      .get(f.instrument, f.tf, f.closeTime, f.version) as { frame_hash: string; patterns_json: string | null } | undefined;
    const pats = patterns ? JSON.stringify([...patterns].sort()) : null;
    if (prev) {
      if (pats !== null && prev.patterns_json === null) {
        this.db.prepare('UPDATE ta_frames SET patterns_json=? WHERE instrument_id=? AND tf=? AND close_time=? AND version=?')
          .run(pats, f.instrument, f.tf, f.closeTime, f.version);
      }
      return { hash, mismatch: prev.frame_hash !== hash || (pats !== null && prev.patterns_json !== null && prev.patterns_json !== pats) };
    }
    this.db.prepare(`INSERT INTO ta_frames (instrument_id, tf, close_time, version, values_json, structure, warm, frame_hash, computed_at, patterns_json)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(f.instrument, f.tf, f.closeTime, f.version, JSON.stringify(f.values), f.structure, f.warm ? 1 : 0, hash, now, pats);
    return { hash, mismatch: false };
  }

  /**
   * Candle patterns (WP-51) of the last n frames with closeTime <= t, newest first. `patterns` is null for a frame
   * stored before migration 0004 that was not recomputed since.
   */
  patternsAsOf(instrument: InstrumentId, tf: Tf, version: string, t: number, limit: number): Array<{ closeTime: number; patterns: string[] | null }> {
    const rows = this.db.prepare(`SELECT close_time, patterns_json FROM ta_frames WHERE instrument_id=? AND tf=? AND version=? AND close_time<=?
        ORDER BY close_time DESC LIMIT ?`).all(instrument, tf, version, t, limit) as Row[];
    return rows.map((r) => ({ closeTime: n(r.close_time), patterns: r.patterns_json === null ? null : (JSON.parse(s(r.patterns_json)) as string[]) }));
  }

  /** closeTimes of the stored frames with closeTime >= from (the analysis backfill skips them). */
  frameCloseTimes(instrument: InstrumentId, tf: Tf, version: string, from: number): number[] {
    return (this.db.prepare('SELECT close_time FROM ta_frames WHERE instrument_id=? AND tf=? AND version=? AND close_time>=? ORDER BY close_time')
      .all(instrument, tf, version, from) as Row[]).map((r) => n(r.close_time));
  }

  /** The latest frame with closeTime <= t. */
  frameAt(instrument: InstrumentId, tf: Tf, version: string, t: number): AnalysisFrame | undefined {
    const r = this.db.prepare('SELECT * FROM ta_frames WHERE instrument_id=? AND tf=? AND version=? AND close_time<=? ORDER BY close_time DESC LIMIT 1')
      .get(instrument, tf, version, t) as Row | undefined;
    return r && { instrument, tf, closeTime: n(r.close_time), version, values: JSON.parse(s(r.values_json)), structure: s(r.structure) as AnalysisFrame['structure'], warm: r.warm === 1 };
  }

  /** The last n frames with closeTime <= t, oldest first (a family's feature history). */
  frames(instrument: InstrumentId, tf: Tf, version: string, t: number, limit: number): AnalysisFrame[] {
    const rows = this.db.prepare(`SELECT * FROM ta_frames WHERE instrument_id=? AND tf=? AND version=? AND close_time<=?
        ORDER BY close_time DESC LIMIT ?`).all(instrument, tf, version, t, limit) as Row[];
    return rows.reverse().map((r) => ({
      instrument, tf, closeTime: n(r.close_time), version, values: JSON.parse(s(r.values_json)),
      structure: s(r.structure) as AnalysisFrame['structure'], warm: r.warm === 1,
    }));
  }

  /** Append-only: an event already stored keeps its first finalAt. */
  appendEvents(events: StructureEvent[], version: string): number {
    const ins = this.db.prepare(`INSERT OR IGNORE INTO structure_events (id, version, instrument_id, tf, kind, drawn_at, final_at, price, top, bottom, level_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    let added = 0;
    tx(this.db, () => {
      for (const e of events) {
        const r = ins.run(e.id, version, e.instrument, e.tf, e.kind, e.drawnAt, e.finalAt, toCanonical(e.price),
          e.top ? toCanonical(e.top) : null, e.bottom ? toCanonical(e.bottom) : null, e.levelId ?? null);
        added += Number(r.changes);
      }
    });
    return added;
  }

  /** Events known at t: always filtered on final_at, never drawn_at (D15). */
  eventsAsOf(instrument: InstrumentId, tf: Tf, version: string, t: number, limit = 50): StructureEvent[] {
    return (this.db.prepare(`SELECT * FROM structure_events WHERE instrument_id=? AND tf=? AND version=? AND final_at<=?
        ORDER BY final_at DESC, drawn_at DESC LIMIT ?`).all(instrument, tf, version, t, limit) as Row[]).map((r) => ({
      id: s(r.id), instrument, tf, kind: s(r.kind) as StructureEvent['kind'], drawnAt: n(r.drawn_at), finalAt: n(r.final_at),
      price: D(s(r.price)),
      ...(r.top != null ? { top: optDec(r.top)! } : {}), ...(r.bottom != null ? { bottom: optDec(r.bottom)! } : {}),
      ...(r.level_id != null ? { levelId: s(r.level_id) } : {}),
    }));
  }

  /** Alpha watch state (WP-35), every token ever seen. */
  alphaTokens(): AlphaTokenRow[] {
    return (this.db.prepare('SELECT * FROM alpha_tokens ORDER BY alpha_id').all() as Row[]).map((r) => ({
      alphaId: s(r.alpha_id), instrument: s(r.instrument_id) as InstrumentId, symbol: s(r.symbol), name: s(r.name), chain: s(r.chain),
      contract: (r.contract as string | null) ?? null, listedAt: (r.listed_at as number | null) ?? null, live: r.live === 1, onCex: r.on_cex === 1,
      stock: r.stock === 1, spotSymbol: (r.spot_symbol as string | null) ?? null, perpSymbol: (r.perp_symbol as string | null) ?? null,
      liquidityUsd: (r.liquidity_usd as string | null) ?? null, holders: (r.holders as number | null) ?? null, firstSeen: n(r.first_seen), updatedAt: n(r.updated_at),
    }));
  }

  putAlphaTokens(rows: readonly AlphaTokenRow[]): void {
    const st = this.db.prepare(`INSERT INTO alpha_tokens (alpha_id, instrument_id, symbol, name, chain, contract, listed_at, live, on_cex, stock,
        spot_symbol, perp_symbol, liquidity_usd, holders, first_seen, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(alpha_id) DO UPDATE SET instrument_id=excluded.instrument_id, symbol=excluded.symbol, name=excluded.name, chain=excluded.chain,
        contract=excluded.contract, listed_at=excluded.listed_at, live=excluded.live, on_cex=excluded.on_cex, stock=excluded.stock,
        spot_symbol=excluded.spot_symbol, perp_symbol=excluded.perp_symbol, liquidity_usd=excluded.liquidity_usd, holders=excluded.holders,
        updated_at=excluded.updated_at`);
    tx(this.db, () => {
      for (const r of rows) {
        st.run(r.alphaId, r.instrument, r.symbol, r.name, r.chain, r.contract, r.listedAt, r.live ? 1 : 0, r.onCex ? 1 : 0, r.stock ? 1 : 0,
          r.spotSymbol, r.perpSymbol, r.liquidityUsd, r.holders, r.firstSeen, r.updatedAt);
      }
    });
  }
}
