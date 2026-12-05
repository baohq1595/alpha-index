import { describe, expect, it } from 'vitest';
import { D, type Level } from '@alpha/core';
import type { Snapshot } from '@alpha/snapshot';
import { GuardianOutput, guardianMemoInput, guardianRules, guardianSpec, type GuardianBatch } from '../src/index.ts';

const lvl = (id: string, price: string): Level => ({ id, kind: 'sup', price: D(price), distPct: -1, distAtr: 1, tf: '1h', touches: 2 }) as Level;
const snap = { instrument: 'v1:XYZUSDT', pxRef: D('100'), tickSize: D('0.1'), levels: { items: [lvl('L2', '98'), lvl('L3f9a21bc0d', '95')] }, structure: { recent: [] } } as unknown as Snapshot;
const triage = (asOf: string, pct: string) => `## SNAPSHOT v1:XYZUSDT perp | render_v=7 | as_of=${asOf} | age_s=4\npx_ref=100\nlevels: L2 sup ${pct} (1h) [as_of ${asOf}]\nstructure: E9 sweep_low 15m -1.90% (2 bars ago)`;
const batch = (over: Partial<GuardianBatch['setups'][number]> = {}): GuardianBatch => ({
  setups: [{ tradeId: 'trd_A', side: 'long', snapshot: snap, triage: triage('2026-12-05T08:00:00Z', '-2.00%'), events: [{ id: 'evt_1', kind: 'stop_near', text: 'Price 95.6 is 0.12 R from the stop 95.' }], invalidationLevelId: 'L3f9a21bc0d', stopPrice: D('95'), ...over }],
});
const out = (v: Partial<GuardianOutput['verdicts'][number]>): GuardianOutput => ({ verdicts: [{ tradeId: 'trd_A', verdict: 'TIGHTEN', cites: ['L3f9a21', 'L2'], reason: 'Price is 2% above L2.', ...v }] });

describe('guardian rules', () => {
  it('a verdict that cites the invalidation ref and quotes no stop price or size passes', () => {
    expect(guardianRules(batch(), out({}))).toBeNull();
  });
  it('the invalidation ref must be cited', () => {
    expect(guardianRules(batch(), out({ cites: ['L2'] }))).toMatch(/cite the invalidation ref L3f9a21/);
  });
  it('a stop price, a size word or an unknown ref is refused', () => {
    expect(guardianRules(batch(), out({ reason: 'Move the stop off 95.0 now.' }))).toMatch(/never quote the stop price/);
    expect(guardianRules(batch(), out({ reason: 'Cut the position size by half.' }))).toMatch(/never mention position size/);
    expect(guardianRules(batch(), out({ cites: ['L3f9a21', 'Ldeadbe'] }))).toMatch(/Ldeadbe is not a ref/);
  });
  it('cites may be empty (unless an invalidation ref is given); a trade id is never a cite', () => {
    const bare = batch({ invalidationLevelId: undefined, triage: '## SNAPSHOT v1:XYZUSDT perp\npx_ref=100\nlevels: none\nstructure: none', events: [{ id: 'evt_1', kind: 'funding_flip', text: 'Funding flipped to 0.010%: the trade now pays it.' }] });
    expect(guardianRules(bare, out({ cites: [], reason: 'Funding now costs the trade.' }))).toBeNull();
    expect(guardianRules(batch({ invalidationLevelId: undefined }), out({ cites: [], reason: 'Weaker.' }))).toBeNull();
    expect(guardianRules(batch(), out({ cites: [], reason: 'Weaker.' }))).toMatch(/cite the invalidation ref L3f9a21/);
    expect(GuardianOutput.safeParse({ verdicts: [{ tradeId: 'trd_A', verdict: 'HOLD', cites: ['trd_01ABC'], reason: 'x' }] }).success).toBe(false);
    expect(GuardianOutput.safeParse({ verdicts: [{ tradeId: 'trd_A', verdict: 'HOLD', cites: [], reason: 'x' }] }).success).toBe(true);
  });
  it('exactly one verdict per setup', () => {
    expect(guardianRules(batch(), { verdicts: [] })).toMatch(/exactly one verdict per SETUP/);
    expect(guardianRules(batch(), { verdicts: [...out({}).verdicts, ...out({}).verdicts] })).toMatch(/exactly one verdict/);
  });
});

describe('guardian prompt and memo', () => {
  it('the prompt names the invalidation ref and prints refs, not full ids, in the alert lines', () => {
    const b = batch({ events: [{ id: 'evt_1', kind: 'invalidation_near', text: 'Warning: 15m structure swept a low at 95.6 [L3f9a21bc0d].' }] });
    const content = String(guardianSpec.prompt(b).messages[0]!.content);
    expect(content).toContain('### SETUP tradeId=trd_A side=long invalidation_ref=L3f9a21');
    expect(content).toContain('[L3f9a21]');
    expect(content).not.toContain('L3f9a21bc0d');
  });
  it('the memo input ignores times and ages and puts % in 0.25 bins', () => {
    const a = guardianMemoInput(batch({ triage: triage('2026-12-05T08:00:00Z', '-2.00%') }));
    const b = guardianMemoInput(batch({ triage: triage('2026-12-05T08:05:00Z', '-2.06%') }));
    const c = guardianMemoInput(batch({ triage: triage('2026-12-05T08:05:00Z', '-2.20%') }));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
  it('the idempotency key is the tick\'s guardian event rows', () => {
    const k1 = guardianSpec.key(batch());
    const k2 = guardianSpec.key(batch({ events: [{ id: 'evt_2', kind: 'stop_near', text: 'Price 95.6 is 0.12 R from the stop 95.' }] }));
    expect(k1.eventId).not.toBe(k2.eventId);
    expect(k1.memoInput).toBe(k2.memoInput);
    expect(k1.symbol).toBe('v1:XYZUSDT');
  });
});
