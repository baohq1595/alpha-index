import { describe, expect, it } from 'vitest';
import { liveGuard, type ApiRestrictions, type LiveGuardInput } from '../src/live-guard.ts';

const good: ApiRestrictions = { ipRestrict: true, enableWithdrawals: false, enableFutures: true, enableReading: true };
const input = (over: Partial<LiveGuardInput> = {}): LiveGuardInput => ({
  liveConfirm: 'I_UNDERSTAND', testnet: false, tradingDbPath: '/data/live.db', restBase: 'https://fapi.binance.com',
  riskConfig: { version: 2, changedBy: 'owner', startingEquityUsd: '1000' }, keys: { trade: true, read: true },
  restrictions: { trade: async () => good, read: async () => ({ ...good, ipRestrict: false, enableFutures: false }) },
  ...over,
});

describe('live guard (WP-33)', () => {
  it('passes with an owner-set starting capital, the live DB, the live host and a restricted key', async () => {
    expect(await liveGuard(input())).toEqual({ ok: true, failures: [], warnings: [] });
  });

  it('reports every failure at once: confirm, DB, seeded risk config, host, key restrictions', async () => {
    const r = await liveGuard(input({
      liveConfirm: 'yes', tradingDbPath: '/data/paper.db', riskConfig: { version: 1, changedBy: 'seed', startingEquityUsd: '0' },
      restBase: 'https://demo-fapi.binance.com',
      restrictions: { trade: async () => ({ ipRestrict: false, enableWithdrawals: true, enableFutures: false }), read: async () => ({ ...good, enableWithdrawals: true }) },
    }));
    expect(r.ok).toBe(false);
    expect(r.failures).toEqual([
      'LIVE_CONFIRM must be I_UNDERSTAND',
      'live must use its own trading DB (live.db), not paper.db',
      'risk_config v1 is the seeded default; the owner must set the starting capital (a new risk_config version)',
      'risk_config.startingEquityUsd must be above 0',
      'BINANCE_TESTNET=false but the execution host is demo-fapi.binance.com (expected fapi.binance.com)',
      'trade key can withdraw: turn withdrawals off',
      'trade key has no IP allow-list: restrict it to the desk IP',
      'trade key cannot trade futures',
      'read key can withdraw: turn withdrawals off',
    ]);
  });

  it('testnet: the key check is skipped with a warning, and a live host is refused', async () => {
    const ok = await liveGuard(input({ testnet: true, restBase: 'https://demo-fapi.binance.com', restrictions: undefined }));
    expect([ok.ok, ok.warnings.length]).toEqual([true, 1]);
    const bad = await liveGuard(input({ testnet: true, restrictions: undefined }));
    expect(bad.failures).toEqual(['BINANCE_TESTNET=true but the execution host is fapi.binance.com (expected demo-fapi.binance.com or testnet.binancefuture.com)']);
  });

  it('a restrictions call that fails is a failure, not a pass', async () => {
    const r = await liveGuard(input({ restrictions: { trade: async () => { throw new Error('HTTP 401 -2015'); }, read: async () => good } }));
    expect(r.failures).toEqual(['trade key restrictions could not be read: HTTP 401 -2015']);
  });
});
