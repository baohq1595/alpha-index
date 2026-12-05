// The LLM inputs a replay item becomes (WP-28): built the way the runtime builds them, from market.db as of the item's
// time. Backtest trades have no plan card, so a setup has no invalidation level and its position R comes from the
// trade's first stop.
import { D, type InstrumentId } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';
import { buildLevels } from '@alpha/analysis';
import type { AuditIn, BriefIn, GuardianSetup } from '@alpha/llm';
import { render, renderBrief, snapshot, type RiskView, type Snapshot, type SnapshotSources } from '@alpha/snapshot';
import type { ReplayItem } from './replay-set.ts';

export const REPLAY_RISK: RiskView = { state: 'ACTIVE', heatPct: 0, heatCapPct: 3, newEntry: 'ALLOWED' };

const sources = (market: MarketRepo, analysisVersion: string): SnapshotSources => ({
  market, analysisVersion, levels: (input) => buildLevels(input), risk: () => REPLAY_RISK,
});

/** an instrument's snapshot at t; reads ignore the ingestion horizon (backfilled rows were ingested later) */
export function snapshotAt(market: MarketRepo, analysisVersion: string, i: InstrumentId, t: number, extra: Partial<SnapshotSources> = {}): Snapshot {
  return snapshot({ ...sources(market, analysisVersion), ...extra }, i, t, Number.MAX_SAFE_INTEGER);
}

/** the guardian setup of one item: its triage view with the position line, and its events */
export function guardianSetup(market: MarketRepo, analysisVersion: string, it: ReplayItem): GuardianSetup {
  const i = it.instrument as InstrumentId;
  const entry = D(it.entry);
  const risk = entry.minus(it.initialStop).abs();
  const dir = it.side === 'long' ? 1 : -1;
  const position = {
    id: it.tradeId, side: it.side, entry, stopLevelId: 'atr', targetLevelIds: [],
    rOpen: risk.gt(0) ? D(it.mark).minus(entry).mul(dir).div(risk).toNumber() : 0, liqDistPct: null, riskPct: 0,
  };
  const s = snapshotAt(market, analysisVersion, i, it.t, {
    pxRef: () => ({ price: D(it.mark), ts: it.t, src: 'replay.1h_close' }),
    position: () => ({ position }),
  });
  return {
    tradeId: it.tradeId, side: it.side, snapshot: s, triage: render(s, 'triage').text, stopPrice: D(it.stop), initialStop: D(it.initialStop),
    events: it.events.map((e, k) => {
      const sid = typeof e.detail.eventId === 'string' ? e.detail.eventId : undefined;
      const price = sid ? s.structure.recent.find((x) => x.id === sid)?.price : undefined;
      return { id: `${it.id}:${k}`, kind: e.kind, text: e.text, ...(sid ? { structureId: sid } : {}), ...(price ? { price } : {}) };
    }),
  };
}

/** an audit's input: the plan view of an instrument at t, with no position */
export function auditInput(market: MarketRepo, analysisVersion: string, id: string, i: InstrumentId, t: number): AuditIn {
  const s = snapshotAt(market, analysisVersion, i, t);
  return { id, symbol: i, snapshot: s, view: render(s, 'plan').text };
}

/** a brief over the given instruments at t (those without data are left out, as the server does) */
export function briefInput(market: MarketRepo, analysisVersion: string, id: string, watch: readonly InstrumentId[], t: number): BriefIn {
  const snaps: Snapshot[] = [];
  for (const i of watch) {
    try {
      snaps.push(snapshotAt(market, analysisVersion, i, t));
    } catch {
      // no data for this instrument at t
    }
  }
  return { id, slot: 'adhoc', rendered: renderBrief({ t, risk: REPLAY_RISK, openTrades: 0, snapshots: snaps }) };
}
