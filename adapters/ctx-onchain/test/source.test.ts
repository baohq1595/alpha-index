import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createLogger, HOLDER_WARNINGS, ManualClock, onchainWarnings, type OnchainTokenRef } from '@alpha/core';
import { contextSourceContract } from '@alpha/contract-tests';
import { OnchainSource, parseGoplus, type FetchFn } from '../src/index.ts';

/**
 * WP-37 on the responses recorded for spike S4 (6 Dec 2026, public, no key): GoPlus token security (BSC and Solana
 * shapes) and DexScreener token pairs. SHARE (BSC): a custody contract holds 75% (left out of the adjusted share), and
 * the three liquidity sources disagree. YZY (Solana): five wallets hold 94%: a holder warning.
 */
const fx = (n: string) => readFileSync(join(import.meta.dirname, 'fixtures', `${n}.json`), 'utf8');
const RECORDED = Date.UTC(2026, 11, 6, 12, 30);
const silent = createLogger({ level: 'silent' });
const SHARE: OnchainTokenRef = { chain: '56', contract: '0xe5E5e1d77125Fc910D8f39cDd55B7A24Ec69ce34', venueLiquidityUsd: '3253697.83631369816834804400733249525', venueHolders: 63546 };
const YZY: OnchainTokenRef = { chain: 'CT_501', contract: 'DrZ26cKJDksVRWib3DVVsjo9eeXccc7hKhDJviiYEEZY', venueLiquidityUsd: '37991108.47586643971678814918509896782066', venueHolders: 17893 };
const TOKENS: Record<string, OnchainTokenRef> = { SHARE, YZY };

function serve(status = 200): { fetch: FetchFn; urls: string[] } {
  const urls: string[] = [];
  return {
    urls,
    fetch: async (url) => {
      urls.push(url);
      if (status !== 200) return new Response('{}', { status });
      const u = new URL(url);
      const body = u.pathname === '/api/v1/token_security/56' ? fx('goplus_token_security_56_SHARE')
        : u.pathname === '/api/v1/solana/token_security' ? fx('goplus_solana_token_security_YZY')
          : u.pathname.startsWith('/token-pairs/v1/bsc/') ? fx('dexscreener_token_pairs_v1_bsc_SHARE')
            : u.pathname.startsWith('/token-pairs/v1/solana/') ? fx('dexscreener_token_pairs_v1_solana_YZY') : '[]';
      return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
    },
  };
}
const source = (s = serve(), clock = new ManualClock(RECORDED)) =>
  new OnchainSource({ clock, logger: silent, tokenOf: (c) => TOKENS[c], fetch: s.fetch, sleep: async () => undefined });

contextSourceContract('onchain (recorded GoPlus and DexScreener responses)', {
  make: () => source(),
  makeFailing: () => source(serve(503)),
  canonical: 'YZY',
  t: RECORDED,
});

describe('OnchainSource (WP-37)', () => {
  it('YZY (Solana): adjusted top-10 96.69%, one wallet 27% → TOP10_EXTREME and TOP_HOLDER_HIGH (GoPlus sees only small Solana pools)', async () => {
    const b = (await source().fetch('YZY', RECORDED))!;
    expect([b.top10RawPct, b.top10AdjPct, b.topHolderAdjPct, b.excludedHolders, b.holderCount]).toEqual([96.69, 96.69, 27, 0, 17924]);
    expect(b.warnings).toEqual(['TOP10_EXTREME', 'TOP_HOLDER_HIGH', 'LIQUIDITY_DISAGREE']);
    expect(b.warnings.some((w) => HOLDER_WARNINGS.has(w))).toBe(true);
    expect(b.liquidity.map((l) => l.src)).toEqual(['venue', 'goplus', 'dexscreener']);
  });

  it('SHARE (BSC): the 75% custody contract and the other contracts are left out; liquidity sources disagree 10×+ and are all kept', async () => {
    const s = serve();
    const b = (await source(s).fetch('SHARE', RECORDED))!;
    expect([b.top10RawPct, b.top10AdjPct, b.excludedHolders, b.honeypot]).toEqual([93.53, 2.25, 9, false]);
    expect(b.liquidity).toEqual([{ src: 'venue', usd: '3253697.84' }, { src: 'goplus', usd: '1122276.57' }, { src: 'dexscreener', usd: '2.20' }]);
    expect(b.warnings).toEqual(['LIQUIDITY_DISAGREE']);
    // one address per GoPlus call (without a key it answers only the first)
    expect(s.urls.filter((u) => u.includes('gopluslabs'))[0]).toContain('contract_addresses=0xe5E5e1d77125Fc910D8f39cDd55B7A24Ec69ce34');
  });

  it('a coin with no known contract (every perp-only coin) has no block and makes no call', async () => {
    const s = serve();
    expect(await source(s).fetch('BTC', RECORDED)).toBeNull();
    expect(s.urls).toEqual([]);
  });

  it('a burn address, a locked holder and a tagged pool are left out of the adjusted share', () => {
    const h = parseGoplus({ holders: [
      { address: '0x000000000000000000000000000000000000dead', percent: '0.4', is_contract: 0, is_locked: 0, tag: '' },
      { address: '0xa', percent: '0.2', is_contract: 0, is_locked: 1, tag: '' },
      { address: '0xb', percent: '0.1', is_contract: 0, is_locked: 0, tag: 'PancakeSwap V2' },
      { address: '0xc', percent: '0.05', is_contract: 0, is_locked: 0, tag: '' },
    ] });
    expect([h.top10RawPct, h.top10AdjPct, h.topHolderAdjPct, h.excludedHolders]).toEqual([75, 5, 5, 3]);
  });

  it('thresholds: >50% extreme, 20–50% high, one holder >10%, liquidity <$10k', () => {
    const base = { chain: '56', contract: '0x1', holderCount: 10, top10RawPct: 0, excludedHolders: 0, honeypot: null };
    expect(onchainWarnings({ ...base, top10AdjPct: 30, topHolderAdjPct: 8, liquidity: [{ src: 'venue', usd: '9000' }] })).toEqual(['TOP10_HIGH', 'LIQUIDITY_LOW']);
    expect(onchainWarnings({ ...base, top10AdjPct: 20, topHolderAdjPct: 10, liquidity: [{ src: 'venue', usd: '50000' }] })).toEqual([]);
  });
});
