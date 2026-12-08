import { describe, expect, it } from 'vitest';
import { agentWallet } from '@alpha/adapter-venue-hyperliquid';
import { createLogger, loadConfig } from '@alpha/core';
import { openDb, TradingRepo } from '@alpha/db';
import { BrokerStore } from '@alpha/broker';
import { hyperliquidGuard, liveGuard, type ApiRestrictions, type HyperliquidGuardInput, type LiveGuardInput } from '../src/live-guard.ts';
import { binanceExecutionMarkets, hyperliquidLive, runHyperliquidGuard, runLiveGuard } from '../src/live-desk.ts';

const good: ApiRestrictions = { ipRestrict: true, enableWithdrawals: false, enableFutures: true, enableReading: true };
const input = (over: Partial<LiveGuardInput> = {}): LiveGuardInput => ({
  liveConfirm: 'I_UNDERSTAND', testnet: false, tradingDbPath: '/data/live.db', restBases: { usdm: 'https://fapi.binance.com' },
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
      restBases: { usdm: 'https://demo-fapi.binance.com' },
      restrictions: { trade: async () => ({ ipRestrict: false, enableWithdrawals: true, enableFutures: false }), read: async () => ({ ...good, enableWithdrawals: true }) },
    }));
    expect(r.ok).toBe(false);
    expect(r.failures).toEqual([
      'LIVE_CONFIRM must be I_UNDERSTAND',
      'live must use its own trading DB (live.db), not paper.db',
      'risk_config v1 is the seeded default; the owner must set the starting capital (a new risk_config version)',
      'risk_config.startingEquityUsd must be above 0',
      'BINANCE_TESTNET=false but the usdm execution host is demo-fapi.binance.com (expected fapi.binance.com)',
      'trade key can withdraw: turn withdrawals off',
      'trade key has no IP allow-list: restrict it to the desk IP',
      'trade key cannot trade futures',
      'read key can withdraw: turn withdrawals off',
    ]);
  });

  it('testnet: the key check is skipped with a warning, and a live host is refused', async () => {
    const ok = await liveGuard(input({ testnet: true, restBases: { usdm: 'https://demo-fapi.binance.com' }, restrictions: undefined }));
    expect([ok.ok, ok.warnings.length]).toEqual([true, 1]);
    const bad = await liveGuard(input({ testnet: true, restrictions: undefined }));
    expect(bad.failures).toEqual(['BINANCE_TESTNET=true but the usdm execution host is fapi.binance.com (expected demo-fapi.binance.com or testnet.binancefuture.com)']);
  });

  it('a restrictions call that fails is a failure, not a pass', async () => {
    const r = await liveGuard(input({ restrictions: { trade: async () => { throw new Error('HTTP 401 -2015'); }, read: async () => good } }));
    expect(r.failures).toEqual(['trade key restrictions could not be read: HTTP 401 -2015']);
  });

  it('no Binance execution market (Hyperliquid only): no Binance key, host or restriction check (open item 30)', async () => {
    let asked = 0;
    const count = async () => { asked++; return good; };
    const r = await liveGuard(input({ restBases: {}, keys: { trade: false, read: false }, restrictions: { trade: count, read: count } }));
    expect(r).toEqual({ ok: true, failures: [], warnings: [] });
    expect(asked).toBe(0);
    // the common checks still run
    const bad = await liveGuard(input({ restBases: {}, keys: { trade: false, read: false }, tradingDbPath: '/data/paper.db' }));
    expect(bad.failures).toEqual(['live must use its own trading DB (live.db), not paper.db']);
    // with a Binance market the keys are required again
    const keyless = await liveGuard(input({ keys: { trade: false, read: false } }));
    expect(keyless.failures).toContain('BINANCE_TRADE_KEY and BINANCE_TRADE_SECRET are required');
  });

  it('spot as an execution market: its own host per network, and the trade key must allow spot', async () => {
    const spot = { ...good, enableFutures: false, enableSpotAndMarginTrading: true };
    expect(await liveGuard(input({ restBases: { spot: 'https://api.binance.com' }, restrictions: { trade: async () => spot, read: async () => good } }))).toEqual({ ok: true, failures: [], warnings: [] });
    const r = await liveGuard(input({ restBases: { usdm: 'https://fapi.binance.com', spot: 'https://demo-api.binance.com' }, restrictions: { trade: async () => good, read: async () => good } }));
    expect(r.failures).toEqual([
      'BINANCE_TESTNET=false but the spot execution host is demo-api.binance.com (expected api.binance.com)',
      'trade key cannot trade spot',
    ]);
    expect((await liveGuard(input({ testnet: true, restBases: { spot: 'https://demo-api.binance.com' }, restrictions: undefined }))).ok).toBe(true);
  });

  it('from config: the Binance markets that execute', () => {
    const cfg = (ex: string) => loadConfig({ ADMIN_TOKEN: 'x'.repeat(32), NOTIFIERS: '', VENUES: 'binance-usdm,binance-spot,hyperliquid', EXECUTION_VENUES: ex });
    expect(binanceExecutionMarkets(cfg('hyperliquid'))).toEqual([]);
    expect(binanceExecutionMarkets(cfg('binance-spot,hyperliquid'))).toEqual(['spot']);
    expect(binanceExecutionMarkets(cfg('binance-usdm,binance-spot'))).toEqual(['usdm', 'spot']);
  });

  it('runLiveGuard on a Hyperliquid-only live config: passes with no Binance key and never calls Binance', async () => {
    const trading = new TradingRepo(openDb(':memory:', 'trading'));
    trading.seedDefaults(0);
    trading.putRiskConfig({ ...trading.riskConfig().config, startingEquityUsd: '1000' }, 'owner', 1);
    const cfg = loadConfig({
      ADMIN_TOKEN: 'x'.repeat(32), NOTIFIERS: '', MODE: 'live', LIVE_CONFIRM: 'I_UNDERSTAND', DATA_DIR: '/data', BINANCE_TESTNET: 'false',
      VENUES: 'binance-usdm,hyperliquid', EXECUTION_VENUES: 'hyperliquid',
      HYPERLIQUID_ACCOUNT_ADDRESS: ACCOUNT, HYPERLIQUID_AGENT_KEY: `0x${'ab'.repeat(32)}`,
    });
    let calls = 0;
    const r = await runLiveGuard(cfg, { trading, clock: { now: () => NOW }, log: silent, fetch: async () => { calls++; throw new Error('no Binance call expected'); } });
    expect(r).toEqual({ ok: true, failures: [], warnings: [] });
    expect(calls).toBe(0);
  });
});

const silent = createLogger({ level: 'silent' });
const ACCOUNT = `0x${'1a'.repeat(20)}`;
const AGENT = `0x${'2b'.repeat(20)}`;
const NOW = Date.UTC(2026, 11, 6);
const hl = (over: Partial<HyperliquidGuardInput> & { roles?: Record<string, unknown> } = {}): HyperliquidGuardInput => {
  const roles: Record<string, unknown> = { [ACCOUNT]: { role: 'user' }, [AGENT]: { role: 'agent', data: { user: ACCOUNT } }, ...over.roles };
  return {
    testnet: true, account: ACCOUNT, agentAddress: AGENT, now: NOW,
    role: async (a) => (roles[a.toLowerCase()] ?? { role: 'missing' }) as { role: string },
    agents: async () => [{ address: AGENT, name: 'desk', validUntil: null }],
    ...over,
  };
};

describe('Hyperliquid live guard (WP-46)', () => {
  it('passes an approved agent of a funded user account on the configured network', async () => {
    expect(await hyperliquidGuard(hl())).toEqual({ ok: true, failures: [], warnings: [] });
  });

  it('refuses the master key: the key\'s address is the account (checked before any request)', async () => {
    let asked = 0;
    const r = await hyperliquidGuard(hl({ agentAddress: ACCOUNT.toUpperCase().replace('0X', '0x'), role: async () => { asked++; return { role: 'user' }; } }));
    expect(r.ok).toBe(false);
    expect(r.failures).toEqual([expect.stringMatching(/own \(master\) key/)]);
    expect(asked).toBe(0);
  });

  it('refuses a key that is not an approved agent, or one approved for another account', async () => {
    const notAgent = await hyperliquidGuard(hl({ roles: { [AGENT]: { role: 'missing' } } }));
    expect(notAgent.failures).toEqual([expect.stringMatching(/not an approved agent on Hyperliquid testnet \(role missing\)/)]);
    const other = await hyperliquidGuard(hl({ roles: { [AGENT]: { role: 'agent', data: { user: `0x${'3c'.repeat(20)}` } } } }));
    expect(other.failures).toEqual([expect.stringMatching(/approved for 0x3c3c…3c3c, not 0x1a1a…1a1a/)]);
  });

  it('the network must match HYPERLIQUID_TESTNET: an account unknown there is the wrong network or unfunded', async () => {
    // mainnet answers for this account and agent: missing (they exist on testnet only)
    const r = await hyperliquidGuard(hl({ testnet: false, roles: { [ACCOUNT]: { role: 'missing' }, [AGENT]: { role: 'missing' } } }));
    expect(r.failures).toEqual([
      expect.stringMatching(/unknown on Hyperliquid mainnet: wrong network \(HYPERLIQUID_TESTNET=false\)/),
      expect.stringMatching(/not an approved agent on Hyperliquid mainnet/),
    ]);
    const sub = await hyperliquidGuard(hl({ roles: { [ACCOUNT]: { role: 'subAccount', data: { master: AGENT } } } }));
    expect(sub.failures).toEqual([expect.stringMatching(/is a subAccount/)]);
  });

  it('an ended agent approval fails; one ending within 14 days warns; a read error fails the role check', async () => {
    const ended = await hyperliquidGuard(hl({ agents: async () => [{ address: AGENT, name: 'desk', validUntil: NOW - 1 }] }));
    expect(ended.failures).toEqual([expect.stringMatching(/approval "desk" ended/)]);
    const soon = await hyperliquidGuard(hl({ agents: async () => [{ address: AGENT, name: 'desk', validUntil: NOW + 3 * 86_400_000 }] }));
    expect([soon.ok, soon.warnings]).toEqual([true, [expect.stringMatching(/ends in 3.0 days/)]]);
    const down = await hyperliquidGuard(hl({ role: async () => { throw new Error('HTTP 502'); } }));
    expect(down.failures).toEqual(['account role could not be read: HTTP 502', 'agent role could not be read: HTTP 502']);
  });

  it('from config: the agent address comes from HYPERLIQUID_AGENT_KEY, and the master key is refused', async () => {
    const key = `0x${'ab'.repeat(32)}` as const;
    const signer = agentWallet(key).address;
    const base = {
      ADMIN_TOKEN: 'x'.repeat(32), NOTIFIERS: '', MODE: 'live', LIVE_CONFIRM: 'I_UNDERSTAND', BINANCE_TRADE_KEY: 'k'.repeat(16), BINANCE_TRADE_SECRET: 's'.repeat(16),
      BINANCE_READ_KEY: 'r'.repeat(16), BINANCE_READ_SECRET: 't'.repeat(16), VENUES: 'binance-usdm,hyperliquid', EXECUTION_VENUES: 'binance-usdm,hyperliquid', HYPERLIQUID_AGENT_KEY: key,
    };
    const store = new BrokerStore(openDb(':memory:', 'trading'));
    const asked: string[] = [];
    // the SDK's info transport: the account is a user, the signer is its agent
    const request = { isTestnet: true, request: async <T>(_e: string, p: unknown): Promise<T> => {
      const q = p as { type: string; user: string };
      asked.push(q.type);
      if (q.type === 'userRole') return (q.user.toLowerCase() === signer.toLowerCase() ? { role: 'agent', data: { user: ACCOUNT } } : { role: 'user' }) as T;
      return [] as T;
    } };
    const make = (account: string) => {
      const cfg = loadConfig({ ...base, HYPERLIQUID_ACCOUNT_ADDRESS: account });
      return { cfg, x: hyperliquidLive(cfg, { clock: { now: () => NOW }, log: silent, store, onStreamStatus: () => undefined, request }) };
    };
    const ok = make(ACCOUNT);
    expect(ok.x.agentAddress).toBe(signer);
    const g = await runHyperliquidGuard(ok.cfg, ok.x, NOW);
    expect([g.ok, g.failures]).toEqual([true, []]);
    expect(g.warnings).toEqual([expect.stringMatching(/not in the account's named agents/)]);
    // HYPERLIQUID_ACCOUNT_ADDRESS set to the key's own address: the key is the master key
    const master = make(signer);
    expect((await runHyperliquidGuard(master.cfg, master.x, NOW)).failures).toEqual([expect.stringMatching(/own \(master\) key/)]);
    expect(asked).toEqual(['userRole', 'userRole', 'extraAgents']);
  });
});
