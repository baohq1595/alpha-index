// What the desk shows and what the risk engine reads: the radar list at the last close, one coin's radar facts,
// and the protection facts (ATTN_CHASE and friends) for any instrument.
import { D, type Decimal, type InstrumentId } from '@alpha/core';
import type { AttentionEventRow, AttentionFrameRow, AttentionRepo } from '@alpha/db';
import { longPotential, type DailyTrend, type Potential } from './potential.ts';
import { ATTENTION_VERSION, LABEL_NAMES, RADAR_CONFIG, RADAR_FEATURES_VERSION, type AttentionLabel, type RadarConfig } from './config.ts';

/** The protection facts, the same shape as @alpha/risk's AttentionRisk (kept structural so radar does not import risk). */
export interface AttentionProtection {
  chase: { label: string; eventId: string; until: number } | null;
  unshortable: { eventId: string; until: number } | null;
  depth2PctUsd: number | null;
  depth2MaxShare: number;
  squeezeFunding8h: number;
  shortStopMin: Decimal | null;
}

export type RadarStatus =
  | { kind: 'candidate'; familyVersion: string; familyStatus: string; signalId: string }
  | { kind: 'blocked'; reason: string; until?: number; longsOnly: boolean }
  | { kind: 'watch' };

export interface RadarListRow {
  instrument: InstrumentId;
  closeTime: number;
  rank: number | null;
  label: AttentionLabel | null;
  labelName: string | null;
  event: { id: string; closeTime: number; tf: string; trigger: string } | null;
  rvol: number | null;
  rvolTod: number | null;
  tradesX: number | null;
  avgTradeX: number | null;
  takerShare: number | null;
  oiChgPct24h: number | null;
  funding8h: number | null;
  /** 1h bars since the attention started (0: no run now); price change since its first hot bar */
  runBars: number | null;
  runChgPct: number | null;
  moveAtr: number | null;
  chgPct: number | null;
  mcapUsd: number | null;
  vol24hUsd: number | null;
  turnover: number | null;
  costBps: number | null;
  spreadBps: number | null;
  depth2Usd: number | null;
  shortable: boolean;
  status: RadarStatus;
  /** long potential (potential.ts): the list is sorted by it, highest first */
  potential: Potential;
}

export interface CandidateLookup {
  /** a paper or promoted family's signal on this instrument at or after `since`, if any */
  (instrument: InstrumentId, since: number): { familyVersion: string; familyStatus: string; signalId: string } | null;
}

const v = (f: AttentionFrameRow['features'], k: string): number | null => (typeof f[k] === 'number' ? (f[k] as number) : null);

export class RadarView {
  private readonly c: RadarConfig;
  constructor(private readonly repo: AttentionRepo, config?: RadarConfig) {
    this.c = config ?? RADAR_CONFIG;
  }

  /** Radar events of the last `windowMs` on one instrument, newest first. */
  recentEvents(i: InstrumentId, t: number, windowMs: number): AttentionEventRow[] {
    return this.repo.events({ from: t - windowMs, to: t, instrument: i, limit: 50 }).filter((e) => e.version === ATTENTION_VERSION);
  }

  /**
   * Protection facts for any instrument at t. Null when the coin has no radar event in the window and no radar frame
   * in the last two hours (not a radar coin: no radar rule applies).
   */
  protection(i: InstrumentId, t: number, o: { shortable: boolean; depth2PctUsd: number | null }): AttentionProtection | null {
    const p = this.c.protection;
    const evs = this.recentEvents(i, t, Math.max(p.chaseWindowMs, p.unshortableWindowMs));
    const last1h = this.repo.lastFrameClose('1h', RADAR_FEATURES_VERSION, t);
    const inBand = last1h !== null && t - last1h <= 2 * 3_600_000 && !!this.repo.frame(i, '1h', last1h, RADAR_FEATURES_VERSION);
    if (!evs.length && !inBand) return null;
    const chaseEv = evs.find((e) => (p.chaseLabels as readonly string[]).includes(e.label) && e.finalAt + p.chaseWindowMs > t);
    const anyEv = evs.find((e) => e.finalAt + p.unshortableWindowMs > t);
    const spike = evs.find((e) => typeof e.facts.high === 'number' && typeof e.facts.atr === 'number' && e.finalAt + p.chaseWindowMs > t);
    return {
      chase: chaseEv ? { label: LABEL_NAMES[chaseEv.label as AttentionLabel] ?? chaseEv.label, eventId: chaseEv.id, until: chaseEv.finalAt + p.chaseWindowMs } : null,
      unshortable: !o.shortable && anyEv ? { eventId: anyEv.id, until: anyEv.finalAt + p.unshortableWindowMs } : null,
      depth2PctUsd: o.depth2PctUsd,
      depth2MaxShare: p.depth2MaxShare,
      squeezeFunding8h: p.squeezeFunding8h,
      shortStopMin: spike ? D(spike.facts.high as number).plus(D(spike.facts.atr as number).mul(p.shortStopAtrAboveHigh)) : null,
    };
  }

  /**
   * The radar list at the last 1h close at or before t: the band's top N by same-hour RVOL among coins passing the
   * floors, plus every coin with an event in the last 24 h. Sorted: events first (newest), then rank.
   */
  list(t: number, o: { venue?: string; candidate?: CandidateLookup; delisting?: (i: InstrumentId) => boolean; inBand?: (i: InstrumentId) => boolean; daily?: (i: InstrumentId) => DailyTrend | null; offHigh24h?: (i: InstrumentId) => number | null } = {}): { closeTime: number | null; rows: RadarListRow[] } {
    const close = this.repo.lastFrameClose('1h', RADAR_FEATURES_VERSION, t);
    if (close === null) return { closeTime: null, rows: [] };
    const frames = this.repo.framesAt('1h', close, RADAR_FEATURES_VERSION).filter((f) => (!o.venue || f.instrument.startsWith(`${o.venue}:`)) && f.finalAt <= t);
    const ranked = frames.filter((f) => v(f.features, 'floors_ok') === 1 && v(f.features, 'rvol_tod') !== null)
      .sort((a, b) => v(b.features, 'rvol_tod')! - v(a.features, 'rvol_tod')!);
    const rank = new Map(ranked.map((f, k) => [f.instrument, k + 1]));
    const day = 24 * 3_600_000;
    const events = this.repo.events({ from: t - day, to: t, limit: 1000 }).filter((e) => e.version === ATTENTION_VERSION && (!o.venue || e.instrument.startsWith(`${o.venue}:`)));
    const latestEvent = new Map<InstrumentId, AttentionEventRow>();
    for (const e of events) if (!latestEvent.has(e.instrument)) latestEvent.set(e.instrument, e);
    const show = new Set<InstrumentId>([...ranked.slice(0, this.c.topN).map((f) => f.instrument), ...latestEvent.keys()]);
    const byInst = new Map(frames.map((f) => [f.instrument, f]));
    const rows: RadarListRow[] = [];
    for (const i of show) {
      // only coins in today's band: a frame or event from before a band change (or a coin that left) is not listed
      if (o.inBand && !o.inBand(i)) continue;
      const f = byInst.get(i)?.features ?? latestEvent.get(i)?.facts as AttentionFrameRow['features'] | undefined;
      if (!f) continue;
      const e = latestEvent.get(i) ?? null;
      const shortable = e ? e.facts.shortable !== false : v(f, 'oi_usd') !== null;
      const status = this.status(i, t, shortable, o);
      const label = (e?.label as AttentionLabel | undefined) ?? null;
      const potential = longPotential({
        features: f, label, shortable, daily: o.daily?.(i) ?? null,
        fresh: byInst.has(i), eventAgeH: e ? Math.round((close - e.closeTime) / 3_600_000) : null, offHigh24hPct: o.offHigh24h?.(i) ?? null,
        blockedReason: status.kind === 'blocked' ? status.reason : null,
      });
      rows.push({
        instrument: i, closeTime: close, rank: rank.get(i) ?? null,
        label, labelName: e ? LABEL_NAMES[e.label as AttentionLabel] ?? e.label : null,
        event: e ? { id: e.id, closeTime: e.closeTime, tf: e.tf, trigger: e.trigger } : null,
        rvol: v(f, 'rvol'), rvolTod: v(f, 'rvol_tod'), tradesX: v(f, 'trades_x'), avgTradeX: v(f, 'avg_trade_x'), takerShare: v(f, 'taker_share'),
        oiChgPct24h: v(f, 'oi_chg_24h_pct'), funding8h: v(f, 'funding_8h'), runBars: v(f, 'run_bars'), runChgPct: v(f, 'run_chg_pct'), moveAtr: v(f, 'move_atr'), chgPct: v(f, 'chg_pct'),
        mcapUsd: v(f, 'mcap_usd'), vol24hUsd: v(f, 'qv_24h'), turnover: v(f, 'turnover_mcap'), costBps: v(f, 'cost_bps'),
        spreadBps: v(f, 'spread_bps'), depth2Usd: v(f, 'depth2_usd'), shortable,
        status, potential,
      });
    }
    // most long potential first; ties: the newer event, then the RVOL rank
    rows.sort((a, b) => b.potential.score - a.potential.score || (b.event?.closeTime ?? -1) - (a.event?.closeTime ?? -1) || (a.rank ?? 1e9) - (b.rank ?? 1e9));
    return { closeTime: close, rows };
  }

  status(i: InstrumentId, t: number, shortable: boolean, o: { candidate?: CandidateLookup; delisting?: (i: InstrumentId) => boolean }): RadarStatus {
    if (o.delisting?.(i)) return { kind: 'blocked', reason: 'delisting notice', longsOnly: false };
    const p = this.protection(i, t, { shortable, depth2PctUsd: null });
    const cand = o.candidate?.(i, t - 2 * 3_600_000);
    if (p?.chase) return { kind: 'blocked', reason: `chase block after ${p.chase.label}`, until: p.chase.until, longsOnly: true };
    if (p?.unshortable) return { kind: 'blocked', reason: 'cannot be shorted: no longs after a spike', until: p.unshortable.until, longsOnly: true };
    if (cand) return { kind: 'candidate', ...cand };
    return { kind: 'watch' };
  }
}
