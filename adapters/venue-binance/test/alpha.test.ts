import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { D, loadConfig, ManualClock, type Instrument } from '@alpha/core';
import { MarketRepo, openDb } from '@alpha/db';
import { alphaAlert, diffAlpha, holderLine, runAlphaWatch } from '@alpha/marketdata';
import { ALPHA_READ_PATHS, BinanceAlphaData, mapExchangeInfo, type FetchFn } from '../src/index.ts';
import { fixture, silent } from './fake-fetch.ts';

/**
 * WP-35 Alpha watch on the recorded S4 responses (docs/spikes/s4-samples, 6 Dec 2026): the read adapter, the
 * graduation detector on a recorded graduation fixture, and the F11 rule that no Alpha order path exists.
 */
type Row = Record<string, unknown>;
const LIST = fixture<{ code: string; data: Row[] }>('alpha/token-list.json');
const KLINES = fixture('alpha/klines-ALPHA_1287USDT-1h.json');
const TICKER = fixture('alpha/ticker-ALPHA_1287USDT.json');
const FAPI = fixture('alpha/fapi-exchangeInfo-extract.json');
const RECORDED = Date.UTC(2026, 11, 6, 12, 30);

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
function served(list: unknown = LIST): { fetch: FetchFn; calls: URL[] } {
  const calls: URL[] = [];
  return {
    calls,
    fetch: async (url) => {
      const u = new URL(url);
      calls.push(u);
      if (u.pathname === ALPHA_READ_PATHS.tokenList) return json(list);
      if (u.pathname === ALPHA_READ_PATHS.klines) return json(KLINES);
      if (u.pathname === ALPHA_READ_PATHS.ticker) return json(TICKER);
      return json({ code: '100001', message: 'not found', data: null }, 404);
    },
  };
}
const alpha = (list?: unknown, now = RECORDED) => new BinanceAlphaData({ clock: new ManualClock(now), logger: silent, fetch: served(list).fetch, sleep: async () => undefined, retries: 0 });

describe('BinanceAlphaData (recorded S4 responses)', () => {
  it('maps the token list, keyed by alphaId (two tokens share the symbol SHARE)', async () => {
    const t = await alpha().tokens();
    expect(t).toHaveLength(9);
    const by = new Map(t.map((x) => [x.alphaId, x]));
    expect(t.filter((x) => x.symbol === 'SHARE').map((x) => x.alphaId)).toEqual(['ALPHA_1287', 'ALPHA_956']);
    const share = by.get('ALPHA_1287')!;
    expect([share.instrument, share.chain, share.live, share.onCex, share.holders]).toEqual(['binance-alpha:ALPHA_1287USDT', '56', true, false, 63546]);
    // 36-digit decimal strings stay exact
    expect(share.liquidityUsd!.toFixed()).toBe('3253697.83631369816834804400733249525');
    expect([by.get('ALPHA_489')!.onCex, by.get('ALPHA_489')!.live, by.get('ALPHA_489')!.cexCoin]).toEqual([true, false, 'NIGHT']);
    expect(by.get('ALPHA_745')!.stock).toBe(true);
    expect(by.get('ALPHA_498')!.holders).toBeNull(); // Sui tokens have no holder count
    // AR-5 snapshot fields: 24 h trade count and the raw listingCex flag
    expect([share.trades24h, share.listingCex]).toEqual([2824, false]);
  });

  it('skips a row without alphaId or symbol (fail closed per token, not for the list); a bad envelope is an error', async () => {
    const list = { ...LIST, data: [...LIST.data, { symbol: 'NOID' }, { alphaId: 'ALPHA_X' }] };
    expect(await alpha(list).tokens()).toHaveLength(9);
    await expect(alpha({ code: '000002', message: 'busy', data: null }).tokens()).rejects.toMatchObject({ code: 'ALPHA_BAD_RESPONSE' });
  });

  it('klines: every field is a string (timestamps too); closed bars in Decimals', async () => {
    const from = 1796544000000;
    const cs = await alpha().candles('ALPHA_1287', '1h', from, from + 4 * 3_600_000);
    expect(cs.length).toBeGreaterThan(0);
    expect([cs[0]!.instrument, cs[0]!.openTime, cs[0]!.closeTime, cs[0]!.open.toFixed()]).toEqual(['binance-alpha:ALPHA_1287USDT', from, from + 3_599_999, '0.06176413']);
    for (const c of cs) expect(c.closeTime).toBeLessThan(RECORDED);
  });

  it('ticker: last price and the order-book quote volume (not the token list volume24h)', async () => {
    const t = await alpha().ticker('ALPHA_1287');
    expect([t.last.toFixed(), t.changePct, t.quoteVolume24h.toFixed()]).toEqual(['0.06224421', 2.04, '77937.05643476']);
  });
});

/**
 * The recorded graduation fixture: the 6 Dec token list and the fapi exchangeInfo extract as "after"; "before" is the
 * same list with the changes undone (each line below says which). Run at CT's perp open (1 Oct 2026 07:45 UTC).
 */
describe('Alpha watch on the recorded graduation fixture', () => {
  const NOW = 1790840700000 + 15 * 60_000;
  const before = () => ({
    ...LIST,
    data: LIST.data
      .filter((r) => r.alphaId !== 'ALPHA_1287') // SHARE (new) was not listed yet
      .map((r) => {
        if (r.alphaId === 'ALPHA_489') return { ...r, cexStates: 0, cexCoinName: '', offline: false, offsell: false, fullyDelisted: false }; // NIGHT still on Alpha
        if (r.alphaId === 'ALPHA_308') return { ...r, offline: false, offsell: false, fullyDelisted: false }; // TOWNS still on Alpha
        if (r.alphaId === 'ALPHA_956') return { ...r, offline: false, offsell: false, fullyDelisted: false }; // old SHARE still on Alpha
        return r;
      }),
  });
  const spotInst = (base: string): Instrument => ({
    id: `binance-spot:${base}USDT`, venue: 'binance-spot', venueSymbol: `${base}USDT`, market: 'spot', canonical: base, base, quote: 'USDT', settle: 'USDT',
    status: 'trading', tickSize: D('0.0001'), stepSize: D('0.1'), minNotional: D('5'), maxLeverage: 1,
  });
  const perps = mapExchangeInfo(FAPI, { venue: 'binance-usdm', kind: 'usdm', now: NOW });
  const spotBefore = [spotInst('BTC')];
  const spotAfter = [spotInst('BTC'), spotInst('NIGHT'), spotInst('TOWNS')];

  async function run(repo: MarketRepo, list: unknown, spot: Instrument[], perp: Instrument[], now: number) {
    return runAlphaWatch(repo, { tokens: await alpha(list, now).tokens(), spot, perp, now, source: 'binance-alpha.tokenList' });
  }

  it('fires one alert per listing, graduation and removal; the token-list flag alone would miss TOWNS and the perp', async () => {
    const repo = new MarketRepo(openDb(':memory:', 'market'));
    const first = await run(repo, before(), spotBefore, [], NOW - 60_000);
    expect([first.baseline, first.events]).toEqual([true, []]);
    const d = await run(repo, LIST, spotAfter, perps, NOW);
    expect(d.events.map((e) => `${e.kind}:${e.token.alphaId}:${e.market?.venueSymbol ?? ''}:${e.witness}`).sort()).toEqual([
      'delisted:ALPHA_956::token_list', // the old SHARE left Alpha with no spot market
      'graduated_perp:ALPHA_1228:CTUSDT:perp_list', // no token-list field marks a perp
      'graduated_spot:ALPHA_308:TOWNSUSDT:spot_list', // cexStates stayed 0: only the spot list sees it
      'graduated_spot:ALPHA_489:NIGHTUSDT:spot_list',
      'listed:ALPHA_1287::token_list',
    ]);
    const ct = d.events.find((e) => e.kind === 'graduated_perp')!;
    expect(ct.market!.opensAt).toBe(1790840700000);
    expect(alphaAlert(ct).html).toContain('<b>Alpha → perp</b> CT');
    expect(alphaAlert(ct).html).toContain('open since 2026-10-01 07:45 UTC');
    expect(alphaAlert(ct).key).toBe('alpha:graduated_perp:ALPHA_1228');
    // WP-37: the holder check goes into the alert, warnings first
    const yzy = { warnings: ['TOP10_EXTREME', 'TOP_HOLDER_HIGH'] as ('TOP10_EXTREME' | 'TOP_HOLDER_HIGH')[], top10AdjPct: 96.69, topHolderAdjPct: 27, excludedHolders: 0 };
    expect(alphaAlert(ct, yzy).html).toContain('\n⚠️ <b>TOP10_EXTREME, TOP_HOLDER_HIGH</b>: top 10 hold 96.69% · top wallet 27%');
    expect(holderLine({ warnings: [], top10AdjPct: 2.25, topHolderAdjPct: 1, excludedHolders: 9 })).toMatch(/^holders: no warning · top 10 hold 2.25%/);
    expect(alphaAlert(ct, 'failed').html).toContain('holders: check failed');
    expect(repo.listingEvents('binance-alpha:ALPHA_1228USDT', Number.MAX_SAFE_INTEGER)).toEqual([{ event: 'alpha_to_perp', eventAt: 1790840700000 }]);
    // the same read again: nothing new (one alert per token and kind, kept across restarts in the listings table)
    expect((await run(repo, LIST, spotAfter, perps, NOW + 60_000)).events).toEqual([]);
  });

  it('a tokenised stock never alerts; a perp opened long ago is an old coin with the same ticker, recorded silently', async () => {
    const repo = new MarketRepo(openDb(':memory:', 'market'));
    await run(repo, before(), spotBefore, [], NOW);
    const later = NOW + 40 * 86_400_000;
    const d = await run(repo, LIST, spotBefore, perps, later);
    expect(d.events.some((e) => e.kind === 'graduated_perp')).toBe(false);
    expect(repo.alphaTokens().find((r) => r.alphaId === 'ALPHA_1228')!.perpSymbol).toBe('CTUSDT');
    expect(d.events.some((e) => e.token.stock)).toBe(false);
  });

  it('a list much shorter than the last one is treated as broken: nothing stored, nothing reported', async () => {
    const repo = new MarketRepo(openDb(':memory:', 'market'));
    await run(repo, LIST, spotAfter, perps, NOW);
    const d = diffAlpha({ prev: repo.alphaTokens(), tokens: (await alpha().tokens()).slice(0, 3), spot: spotAfter, perp: perps, now: NOW });
    expect([d.healthy, d.events]).toEqual([false, []]);
  });
});

describe('F11: no Alpha order path exists in code', () => {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  function sources(dir: string, out: string[] = []): string[] {
    for (const n of readdirSync(dir)) {
      if (n === 'node_modules' || n === 'dist' || n === 'test' || n === 'testnet') continue;
      const p = join(dir, n);
      if (statSync(p).isDirectory()) sources(p, out);
      else if (/\.(ts|tsx|py)$/.test(n)) out.push(p);
    }
    return out;
  }

  it('every /bapi/defi/ path in the source is one of the read-only Alpha paths', () => {
    const allowed = new Set<string>(Object.values(ALPHA_READ_PATHS));
    const found: string[] = [];
    for (const top of ['adapters', 'packages', 'apps', 'tools']) {
      for (const f of sources(join(ROOT, top))) {
        for (const m of readFileSync(f, 'utf8').matchAll(/\/bapi\/defi\/[A-Za-z0-9/_-]+/g)) if (!allowed.has(m[0])) found.push(`${f}: ${m[0]}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('the Alpha adapter has no order methods, and no execution venue may be an Alpha market', () => {
    const proto = BinanceAlphaData.prototype as unknown as Record<string, unknown>;
    for (const m of ['place', 'placeList', 'cancel', 'positions', 'openOrders', 'fills', 'userStream']) expect(proto[m]).toBeUndefined();
    expect(() => loadConfig({ ADMIN_TOKEN: 'x'.repeat(32), NOTIFIERS: '', VENUES: 'binance-usdm,binance-alpha', EXECUTION_VENUES: 'binance-alpha' }))
      .toThrow(/Alpha is alerts only/);
  });
});
