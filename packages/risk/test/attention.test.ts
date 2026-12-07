import { describe, expect, it } from 'vitest';
import { D } from '@alpha/core';
import { checkDraft, type AttentionRisk, type RiskResult } from '../src/index.ts';
import { input } from './helpers.ts';

const codes = (r: RiskResult) => (r.verdict === 'rejected' ? r.rejections.map((x) => x.code) : []);
const T = Date.UTC(2026, 11, 1);
const att = (over: Partial<AttentionRisk> = {}): AttentionRisk => ({
  chase: null, unshortable: null, depth2PctUsd: null, depth2MaxShare: 0.05, squeezeFunding8h: -0.001, shortStopMin: null, ...over,
});
const short = { side: 'short' as const, entry: D(100_000), stop: D(103_000) };

describe('attention radar rules in the risk check', () => {
  it('ATTN_CHASE refuses a new long while the window runs, with the label and the end time; shorts pass', () => {
    const chase = { label: 'Blow-off', eventId: 'att_x', until: T + 3_600_000 };
    const r = checkDraft(input({ market: { attention: att({ chase }) } }));
    expect(codes(r)).toEqual(['ATTN_CHASE']);
    expect(r.verdict === 'rejected' && r.rejections[0]!.detail).toContain('2026-12-01 01:00 UTC');
    // the owner's own ticket gets no override (owner decision: hard block)
    expect(codes(checkDraft(input({ draft: { family: null, draftedBy: 'owner' }, market: { attention: att({ chase }) } })))).toContain('ATTN_CHASE');
    expect(codes(checkDraft(input({ draft: short, market: { attention: att({ chase }) } })))).not.toContain('ATTN_CHASE');
    // after the window: allowed
    expect(codes(checkDraft(input({ market: { attention: att({ chase: { ...chase, until: T } }) } })))).toEqual([]);
  });

  it('ATTN_UNSHORTABLE blocks longs after an event on a coin nobody can short', () => {
    const r = checkDraft(input({ market: { attention: att({ unshortable: { eventId: 'att_y', until: T + 1 } }) } }));
    expect(codes(r)).toEqual(['ATTN_UNSHORTABLE']);
  });

  it('the squeeze guard refuses a short when shorts already pay hard, and a stop inside the spike', () => {
    expect(codes(checkDraft(input({ draft: short, market: { fundingRate8h: -0.001, attention: att() } })))).toContain('ATTN_SQUEEZE');
    expect(codes(checkDraft(input({ draft: { ...short, instrument: { ...input().draft.instrument, market: 'spot' } }, market: { fundingRate8h: -0.01, attention: att() } })))).not.toContain('ATTN_SQUEEZE');
    expect(codes(checkDraft(input({ draft: short, market: { fundingRate8h: -0.0009, attention: att() } })))).not.toContain('ATTN_SQUEEZE');
    expect(codes(checkDraft(input({ draft: short, market: { attention: att({ shortStopMin: D(104_000) }) } })))).toEqual(['ATTN_SHORT_STOP']);
    expect(codes(checkDraft(input({ draft: short, market: { attention: att({ shortStopMin: D(103_000) }) } })))).toEqual([]);
  });

  it('caps notional at 5% of the ±2% depth', () => {
    // the clean BTC long is 1,600 notional: 5% of 30,000 = 1,500 refuses it, 5% of 40,000 passes
    expect(codes(checkDraft(input({ market: { attention: att({ depth2PctUsd: 30_000 }) } })))).toEqual(['ATTN_DEPTH_CAP']);
    expect(codes(checkDraft(input({ market: { attention: att({ depth2PctUsd: 40_000 }) } })))).toEqual([]);
  });

  it('a Watch-row ticket is capped at 0.25% risk; the cap never raises risk', () => {
    const r = checkDraft(input({ draft: { family: null, draftedBy: 'owner', riskCap: { pct: 0.25, reason: 'radar watch' } } }));
    if (r.verdict !== 'ok') throw new Error(JSON.stringify(r.rejections));
    expect(r.card.riskPct).toBeCloseTo(0.25, 12);
    expect(r.card.multipliers).toEqual([{ name: 'radar_cap', value: 0.5 }]);
    const low = checkDraft(input({ market: { inPerpCore: false }, draft: { riskCap: { pct: 0.25, reason: 'radar watch' } } }));
    expect(low.verdict === 'ok' && low.card.multipliers.map((m) => m.name)).toEqual(['venue']);
  });

  it('without radar facts nothing changes', () => {
    expect(codes(checkDraft(input({ draft: { ...short, medianHoldHours: 8 }, market: { fundingRate8h: -0.0015 } })))).toEqual([]);
  });
});
