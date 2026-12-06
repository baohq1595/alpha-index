import { basename } from 'node:path';

/** `GET /sapi/v1/account/apiRestrictions` fields the guard reads (api.binance.com only; no testnet host has it). */
export interface ApiRestrictions {
  ipRestrict: boolean;
  enableWithdrawals: boolean;
  enableFutures: boolean;
  enableReading?: boolean;
}

export interface LiveGuardInput {
  liveConfirm: string | undefined;
  testnet: boolean;
  /** the trading DB file; live must use its own (live.db), never the paper DB */
  tradingDbPath: string;
  /** REST base the execution adapter will call */
  restBase: string;
  /** latest risk_config row: who set it and the starting capital in it */
  riskConfig: { version: number; changedBy: string; startingEquityUsd: string };
  keys: { trade: boolean; read: boolean };
  /** key restrictions per key; absent on testnet (the endpoint is production only) */
  restrictions?: { trade(): Promise<ApiRestrictions>; read(): Promise<ApiRestrictions> };
}

export interface LiveGuardResult { ok: boolean; failures: string[]; warnings: string[] }

const LIVE_HOSTS = ['fapi.binance.com'];
const TESTNET_HOSTS = ['demo-fapi.binance.com', 'testnet.binancefuture.com'];

/**
 * The live guard (WP-33): every check runs and every failure is reported, then MODE=live refuses to start if any
 * failed. Nothing here is skippable by config; testnet only skips the key-restriction call, with a warning.
 */
export async function liveGuard(i: LiveGuardInput): Promise<LiveGuardResult> {
  const failures: string[] = [];
  const warnings: string[] = [];
  if (i.liveConfirm !== 'I_UNDERSTAND') failures.push('LIVE_CONFIRM must be I_UNDERSTAND');
  if (!i.keys.trade) failures.push('BINANCE_TRADE_KEY and BINANCE_TRADE_SECRET are required');
  if (basename(i.tradingDbPath) !== 'live.db') failures.push(`live must use its own trading DB (live.db), not ${basename(i.tradingDbPath)}`);
  if (i.riskConfig.changedBy === 'seed') failures.push(`risk_config v${i.riskConfig.version} is the seeded default; the owner must set the starting capital (a new risk_config version)`);
  if (!(Number(i.riskConfig.startingEquityUsd) > 0)) failures.push('risk_config.startingEquityUsd must be above 0');
  let host = '';
  try {
    host = new URL(i.restBase).host;
  } catch {
    failures.push(`bad REST base ${i.restBase}`);
  }
  if (host) {
    const want = i.testnet ? TESTNET_HOSTS : LIVE_HOSTS;
    if (!want.includes(host)) failures.push(`BINANCE_TESTNET=${i.testnet} but the execution host is ${host} (expected ${want.join(' or ')})`);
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
      if (!r.enableFutures) f.push('trade key cannot trade futures');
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
