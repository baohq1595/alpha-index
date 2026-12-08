import { basename } from 'node:path';

/** `GET /sapi/v1/account/apiRestrictions` fields the guard reads (api.binance.com only; no testnet host has it). */
export interface ApiRestrictions {
  ipRestrict: boolean;
  enableWithdrawals: boolean;
  enableFutures: boolean;
  enableSpotAndMarginTrading?: boolean;
  enableReading?: boolean;
}

/** A Binance market the desk can execute on. */
export type BinanceMarket = 'usdm' | 'spot';

export interface LiveGuardInput {
  liveConfirm: string | undefined;
  testnet: boolean;
  /** the trading DB file; live must use its own (live.db), never the paper DB */
  tradingDbPath: string;
  /**
   * REST base each Binance execution market's adapter will call. Empty: no Binance market executes (a
   * Hyperliquid-only desk), so the Binance keys, hosts and key restrictions are not checked (open item 30).
   */
  restBases: Partial<Record<BinanceMarket, string>>;
  /** latest risk_config row: who set it and the starting capital in it */
  riskConfig: { version: number; changedBy: string; startingEquityUsd: string };
  keys: { trade: boolean; read: boolean };
  /** key restrictions per key; absent on testnet (the endpoint is production only) */
  restrictions?: { trade(): Promise<ApiRestrictions>; read(): Promise<ApiRestrictions> };
}

export interface LiveGuardResult { ok: boolean; failures: string[]; warnings: string[] }

const LIVE_HOSTS: Record<BinanceMarket, string[]> = { usdm: ['fapi.binance.com'], spot: ['api.binance.com'] };
const TESTNET_HOSTS: Record<BinanceMarket, string[]> = { usdm: ['demo-fapi.binance.com', 'testnet.binancefuture.com'], spot: ['demo-api.binance.com'] };

/**
 * The live guard (WP-33): every check runs and every failure is reported, then MODE=live refuses to start if any
 * failed. Nothing here is skippable by config; testnet only skips the key-restriction call, with a warning. The
 * Binance checks (keys, hosts, restrictions) run only for the Binance markets that execute.
 */
export async function liveGuard(i: LiveGuardInput): Promise<LiveGuardResult> {
  const failures: string[] = [];
  const warnings: string[] = [];
  const markets = (Object.keys(i.restBases) as BinanceMarket[]).filter((m) => i.restBases[m] !== undefined);
  if (i.liveConfirm !== 'I_UNDERSTAND') failures.push('LIVE_CONFIRM must be I_UNDERSTAND');
  if (markets.length && !i.keys.trade) failures.push('BINANCE_TRADE_KEY and BINANCE_TRADE_SECRET are required');
  if (basename(i.tradingDbPath) !== 'live.db') failures.push(`live must use its own trading DB (live.db), not ${basename(i.tradingDbPath)}`);
  if (i.riskConfig.changedBy === 'seed') failures.push(`risk_config v${i.riskConfig.version} is the seeded default; the owner must set the starting capital (a new risk_config version)`);
  if (!(Number(i.riskConfig.startingEquityUsd) > 0)) failures.push('risk_config.startingEquityUsd must be above 0');
  if (!markets.length) return { ok: failures.length === 0, failures, warnings };
  for (const m of markets) {
    let host = '';
    try {
      host = new URL(i.restBases[m]!).host;
    } catch {
      failures.push(`bad REST base ${i.restBases[m]}`);
    }
    if (host) {
      const want = (i.testnet ? TESTNET_HOSTS : LIVE_HOSTS)[m];
      if (!want.includes(host)) failures.push(`BINANCE_TESTNET=${i.testnet} but the ${m} execution host is ${host} (expected ${want.join(' or ')})`);
    }
  }
  if (i.testnet) {
    warnings.push('testnet: API key restrictions not checked (the endpoint exists on production only)');
  } else if (!i.restrictions) {
    failures.push('no way to check the API key restrictions');
  } else {
    await check('trade key', i.restrictions.trade, (r) => {
      const f: string[] = [];
      if (r.enableWithdrawals) f.push('trade key can withdraw: turn withdrawals off');
      if (!r.ipRestrict) f.push('trade key has no IP allow-list: restrict it to the desk IP');
      if (markets.includes('usdm') && !r.enableFutures) f.push('trade key cannot trade futures');
      if (markets.includes('spot') && !r.enableSpotAndMarginTrading) f.push('trade key cannot trade spot');
      return f;
    });
    if (i.keys.read) await check('read key', i.restrictions.read, (r) => (r.enableWithdrawals ? ['read key can withdraw: turn withdrawals off'] : []));
  }
  return { ok: failures.length === 0, failures, warnings };

  async function check(name: string, get: () => Promise<ApiRestrictions>, rules: (r: ApiRestrictions) => string[]): Promise<void> {
    try {
      failures.push(...rules(await get()));
    } catch (e) {
      failures.push(`${name} restrictions could not be read: ${(e as Error).message}`);
    }
  }
}

/** What the Hyperliquid guard reads (`userRole`, `extraAgents` on the execution network). */
export interface HyperliquidGuardInput {
  testnet: boolean;
  account: string | undefined;
  /** the address of HYPERLIQUID_AGENT_KEY (never the key itself) */
  agentAddress: string | undefined;
  role(address: `0x${string}`): Promise<{ role: string; data?: { user?: string; master?: string } }>;
  agents(): Promise<Array<{ address: string; name: string; validUntil: number | null }>>;
  now: number;
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const DAY_MS = 86_400_000;

/**
 * The Hyperliquid live guard (WP-46), run when EXECUTION_VENUES includes hyperliquid. The desk signs with an agent
 * (API) wallet, which can trade but cannot withdraw; the account's own key can do both, so startup refuses it. The
 * agent must be approved for this account on the network HYPERLIQUID_TESTNET names, and the account must be a plain
 * user there (a missing account means the wrong network or an unfunded one). Every failure is reported.
 */
export async function hyperliquidGuard(i: HyperliquidGuardInput): Promise<LiveGuardResult> {
  const failures: string[] = [];
  const warnings: string[] = [];
  const net = i.testnet ? 'testnet' : 'mainnet';
  if (!i.account || !i.agentAddress) {
    failures.push('HYPERLIQUID_ACCOUNT_ADDRESS and HYPERLIQUID_AGENT_KEY are required when EXECUTION_VENUES includes hyperliquid');
    return { ok: false, failures, warnings };
  }
  const account = i.account.toLowerCase();
  const agent = i.agentAddress.toLowerCase();
  if (agent === account) {
    failures.push('HYPERLIQUID_AGENT_KEY is the account\'s own (master) key, which can withdraw: approve an agent (API) wallet for the account and use its key');
    return { ok: false, failures, warnings };
  }
  try {
    const r = await i.role(account as `0x${string}`);
    if (r.role === 'missing') failures.push(`account ${short(account)} is unknown on Hyperliquid ${net}: wrong network (HYPERLIQUID_TESTNET=${i.testnet}) or never funded`);
    else if (r.role === 'agent') failures.push(`HYPERLIQUID_ACCOUNT_ADDRESS ${short(account)} is an agent wallet, not the trading account`);
    else if (r.role !== 'user') failures.push(`account ${short(account)} is a ${r.role} on Hyperliquid ${net}; the desk trades a plain user account only`);
  } catch (e) {
    failures.push(`account role could not be read: ${(e as Error).message}`);
  }
  try {
    const r = await i.role(agent as `0x${string}`);
    const of = r.role === 'agent' ? r.data?.user?.toLowerCase() : undefined;
    if (r.role !== 'agent') failures.push(`the agent key's address ${short(agent)} is not an approved agent on Hyperliquid ${net} (role ${r.role}): approve it for the account first`);
    else if (of !== account) failures.push(`the agent key is approved for ${of ? short(of) : 'another account'}, not ${short(account)}`);
  } catch (e) {
    failures.push(`agent role could not be read: ${(e as Error).message}`);
  }
  try {
    const a = (await i.agents()).find((x) => x.address.toLowerCase() === agent);
    if (!a) warnings.push('the agent is not in the account\'s named agents: its approval end is not checked');
    else if (a.validUntil !== null && a.validUntil <= i.now) failures.push(`the agent approval "${a.name}" ended ${new Date(a.validUntil).toISOString()}`);
    else if (a.validUntil !== null && a.validUntil - i.now < 14 * DAY_MS) warnings.push(`the agent approval "${a.name}" ends in ${((a.validUntil - i.now) / DAY_MS).toFixed(1)} days: approve a new one before then`);
  } catch (e) {
    warnings.push(`named agents could not be read: ${(e as Error).message}`);
  }
  return { ok: failures.length === 0, failures, warnings };
}
