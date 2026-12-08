import { describe, expect, it } from 'vitest';
import { potentialTitle, statusText, TIER, usdShort, x1, fundingPct, signedPct } from './radarFormat';
import { emptyForm, ticketBody } from './ticket';

describe('radar formatting', () => {
  it('prints money, ratios and funding the way the list shows them', () => {
    expect([usdShort(38_200_000), usdShort(950_000), usdShort(2.1e9), usdShort(null)]).toEqual(['$38.2M', '$950k', '$2.1B', '—']);
    expect([x1(7.42), x1(null)]).toEqual(['7.4×', '—']);
    expect(fundingPct(0.0011)).toBe('+0.110%');
    expect(signedPct(-8.25, 1)).toBe('-8.3%');
  });
  it('says what a status means', () => {
    expect(statusText({ kind: 'watch' })).toBe('Watch');
    expect(statusText({ kind: 'blocked', reason: 'chase block after Blow-off', until: Date.UTC(2026, 11, 8, 6), longsOnly: true })).toBe('Blocked (longs): chase block after Blow-off until 13:00 GMT+7');
    expect(statusText({ kind: 'candidate', familyVersion: 'attn_fade@1.0.0', familyStatus: 'paper', signalId: 's' })).toBe('Candidate · attn_fade@1.0.0 (paper)');
  });
  it('a radar ticket carries its origin to the server', () => {
    const f = { ...emptyForm(), origin: 'radar:att_0123456789ab', stop: { mode: 'price' as const, text: '1.1' }, targets: [{ mode: 'price' as const, text: '0.9' }] };
    expect(ticketBody('binance-usdm:XYZUSDT', { ...f, side: 'short' })).toMatchObject({ origin: 'radar:att_0123456789ab' });
  });
});

describe('radar times and run age', () => {
  it('shows GMT+7 and a short run age', async () => {
    const { timeDhm, runAge, price } = await import('./radarFormat');
    expect(timeDhm(Date.UTC(2026, 11, 7, 8))).toBe('07 Dec 15:00 GMT+7');
    expect([runAge(0), runAge(1), runAge(2), runAge(17), runAge(50), runAge(null)]).toEqual(['—', 'new', 'new', '17h', '2d', '—']);
    expect([price(0.0778123), price(48186.99)]).toEqual(['0.077812', '48187']);
  });
});

describe('potentialTitle', () => {
  it('names the tier, lists every reason with its points, and says the score is untested', () => {
    const t = potentialTitle({ version: 'potential@1.0.0', score: 37, tier: 'building', reasons: [{ pts: 20, text: 'Early: 2h into the move, +4%' }, { pts: -10, text: 'Cannot be shorted' }] });
    expect(t.split('\n')).toEqual([
      'Long potential 37 (Building: some early signs, not all)',
      '+20  Early: 2h into the move, +4%',
      '-10  Cannot be shorted',
      'potential@1.0.0: a points table, not tested yet; it orders what to look at, it does not say a long will pay',
    ]);
    expect(TIER.avoid.name).toBe('Avoid');
  });
});
