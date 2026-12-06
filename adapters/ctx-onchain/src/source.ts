import {
  AppError, OnchainBlockSchema, onchainWarnings,
  type Block, type Clock, type ContextSource, type Logger, type OnchainBlock, type OnchainTokenRef,
} from '@alpha/core';

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Holder concentration and liquidity for a coin on its chain (WP-37), from two public keyless providers (spike S4):
 * - GoPlus token security: the top 10 holders with contract, lock and tag flags, the holder count, honeypot, and the
 *   pools it knows with their liquidity. One address per call (without a key it answers only the first).
 * - DexScreener token pairs: every pool of the token with its USD liquidity.
 * The provider names stay in this adapter. The block is the core `onchain` schema; GMGN (keyed) is not used.
 */
export const SOURCE_ID = 'onchain';
export const GOPLUS_BASE = 'https://api.gopluslabs.io';
export const DEXSCREENER_BASE = 'https://api.dexscreener.com';

/** The venue's chain id (Alpha token list) → GoPlus path and DexScreener chain id. Unknown chains get no block. */
export const CHAINS: Readonly<Record<string, { goplus: string | null; dex: string | null }>> = {
  '1': { goplus: '/api/v1/token_security/1', dex: 'ethereum' },
  '56': { goplus: '/api/v1/token_security/56', dex: 'bsc' },
  '8453': { goplus: '/api/v1/token_security/8453', dex: 'base' },
  '42161': { goplus: '/api/v1/token_security/42161', dex: 'arbitrum' },
  '146': { goplus: '/api/v1/token_security/146', dex: 'sonic' },
  '59144': { goplus: '/api/v1/token_security/59144', dex: 'linea' },
  'CT_501': { goplus: '/api/v1/solana/token_security', dex: 'solana' },
  // Sui: GoPlus has its own schema (not recorded yet), so only DexScreener
  'CT_784': { goplus: null, dex: 'sui' },
  'CT_195': { goplus: '/api/v1/token_security/tron', dex: 'tron' },
};

/** Addresses that hold burned supply: never a holder that can sell. */
const BURN = new Set(['0x0000000000000000000000000000000000000000', '0x000000000000000000000000000000000000dead', '1nc1nerator11111111111111111111111111111111']);

export interface OnchainSourceOptions {
  clock: Clock;
  logger: Logger;
  /** the chain and contract of a coin; none → no block for it */
  tokenOf: (canonical: string) => OnchainTokenRef | undefined;
  fetch?: FetchFn;
  timeoutMs?: number;
  /** minimum gap between two calls to one provider (GoPlus free plan: 150 CU a minute; DexScreener 300 a minute) */
  minGapMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

interface Holders { holderCount: number | null; top10RawPct: number | null; top10AdjPct: number | null; topHolderAdjPct: number | null; excludedHolders: number; honeypot: boolean | null; poolsUsd: number | null }
const round2 = (x: number) => Math.round(x * 100) / 100;
const num = (v: unknown): number | null => {
  const x = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(x) ? x : null;
};
const usd = (x: number) => x.toFixed(2);

/** GoPlus `result[address]` (EVM or Solana shape) → holder facts. Pure. */
export function parseGoplus(entry: Record<string, unknown>): Holders {
  const holders = Array.isArray(entry.holders) ? (entry.holders as Array<Record<string, unknown>>).slice(0, 10) : [];
  let raw = 0;
  let adj = 0;
  let top = 0;
  let excluded = 0;
  for (const h of holders) {
    const pct = (num(h.percent) ?? 0) * 100;
    raw += pct;
    const addr = String(h.address ?? h.account ?? '').toLowerCase();
    const out = Number(h.is_contract ?? 0) === 1 || Number(h.is_locked ?? 0) === 1 || String(h.tag ?? '') !== '' || BURN.has(addr) || BURN.has(String(h.account ?? ''));
    if (out) { excluded++; continue; }
    adj += pct;
    top = Math.max(top, pct);
  }
  const pools = Array.isArray(entry.dex) ? (entry.dex as Array<Record<string, unknown>>).map((d) => num(d.liquidity) ?? num(d.tvl)).filter((x): x is number => x !== null) : [];
  const hp = num(entry.is_honeypot);
  return {
    holderCount: num(entry.holder_count) !== null ? Math.trunc(num(entry.holder_count)!) : null,
    top10RawPct: holders.length ? round2(Math.min(raw, 100)) : null,
    top10AdjPct: holders.length ? round2(Math.min(adj, 100)) : null,
    topHolderAdjPct: holders.length ? round2(top) : null,
    excludedHolders: excluded,
    honeypot: hp === null ? null : hp === 1,
    poolsUsd: pools.length ? pools.reduce((a, b) => a + b, 0) : null,
  };
}

/** DexScreener pairs → the token's total pool liquidity in USD (pools with no liquidity count as 0); null when none. */
export function parseDexPairs(pairs: unknown): number | null {
  if (!Array.isArray(pairs) || !pairs.length) return null;
  return pairs.reduce((a: number, p: Record<string, unknown>) => a + (num((p.liquidity as Record<string, unknown> | null)?.usd) ?? 0), 0);
}

/**
 * The `onchain` ContextSource: coin scope, refreshed hourly, stale after 6 h. A coin the token resolver does not know
 * (every perp-only coin) has no block. One provider failing leaves its fields empty; both failing is an error.
 */
export class OnchainSource implements ContextSource<OnchainBlock> {
  readonly id = SOURCE_ID;
  readonly block = 'onchain' as const;
  readonly schema = OnchainBlockSchema;
  readonly scope = 'coin' as const;
  readonly refreshMs = 60 * 60_000;
  readonly maxAgeMs = 6 * 60 * 60_000;
  private readonly fetchFn: FetchFn;
  private readonly last = new Map<string, number>();

  constructor(private readonly o: OnchainSourceOptions) {
    this.fetchFn = o.fetch ?? ((url, init) => fetch(url, init));
  }

  async fetch(canonical: string, t: number): Promise<Block<OnchainBlock> | null> {
    const ref = this.o.tokenOf(canonical);
    const chain = ref && CHAINS[ref.chain];
    if (!ref || !chain) return null;
    const errors: string[] = [];
    let h: Holders | null = null;
    if (chain.goplus) {
      try {
        const body = await this.get('goplus', `${GOPLUS_BASE}${chain.goplus}?contract_addresses=${encodeURIComponent(ref.contract)}`) as { code?: number; message?: string; result?: Record<string, Record<string, unknown>> };
        if (body.code !== 1 || !body.result) throw new AppError('CONTEXT_HTTP', `goplus code ${String(body.code)} ${String(body.message ?? '')}`.trim());
        const entry = body.result[ref.contract] ?? body.result[ref.contract.toLowerCase()] ?? Object.values(body.result)[0];
        if (entry) h = parseGoplus(entry);
      } catch (e) { errors.push((e as Error).message); }
    }
    let dexUsd: number | null = null;
    if (chain.dex) {
      try {
        dexUsd = parseDexPairs(await this.get('dex', `${DEXSCREENER_BASE}/token-pairs/v1/${chain.dex}/${encodeURIComponent(ref.contract)}`));
      } catch (e) { errors.push((e as Error).message); }
    }
    if (!h && dexUsd === null && errors.length) throw new AppError('CONTEXT_UNAVAILABLE', `${this.id} ${canonical}: ${errors.join('; ')}`);
    const liquidity: OnchainBlock['liquidity'] = [];
    if (ref.venueLiquidityUsd && /^\d+(\.\d+)?$/.test(ref.venueLiquidityUsd)) liquidity.push({ src: 'venue', usd: usd(Number(ref.venueLiquidityUsd)) });
    if (h?.poolsUsd !== null && h?.poolsUsd !== undefined) liquidity.push({ src: 'goplus', usd: usd(h.poolsUsd) });
    if (dexUsd !== null) liquidity.push({ src: 'dexscreener', usd: usd(dexUsd) });
    const base = {
      chain: ref.chain, contract: ref.contract, holderCount: h?.holderCount ?? ref.venueHolders, top10RawPct: h?.top10RawPct ?? null,
      top10AdjPct: h?.top10AdjPct ?? null, topHolderAdjPct: h?.topHolderAdjPct ?? null, excludedHolders: h?.excludedHolders ?? 0, liquidity, honeypot: h?.honeypot ?? null,
    };
    const block = OnchainBlockSchema.parse({ ...base, warnings: onchainWarnings(base) });
    // the providers give no time of their own: the block is as of when it was read
    const asOf = Math.min(this.o.clock.now(), t);
    return { ...block, asOf, src: this.id, stale: t - asOf > this.maxAgeMs };
  }

  /** One GET with a per-provider gap and a timeout; logs {source, provider, status, latency_ms}. */
  private async get(provider: 'goplus' | 'dex', url: string): Promise<unknown> {
    const gap = this.o.minGapMs ?? 1_000;
    const wait = (this.last.get(provider) ?? -Infinity) + gap - this.o.clock.now();
    if (wait > 0) await (this.o.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms))))(wait);
    this.last.set(provider, this.o.clock.now());
    const t0 = performance.now();
    let res: Response;
    try {
      res = await this.fetchFn(url, { method: 'GET', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(this.o.timeoutMs ?? 10_000) });
    } catch (err) {
      this.o.logger.warn({ source: this.id, provider, status: 0, latency_ms: Math.round(performance.now() - t0), err: (err as Error).message }, 'context request failed');
      throw new AppError('CONTEXT_UNAVAILABLE', `${provider}: ${(err as Error).message}`);
    }
    const line = { source: this.id, provider, status: res.status, latency_ms: Math.round(performance.now() - t0) };
    if (!res.ok) {
      this.o.logger.warn(line, 'context request failed');
      throw new AppError(res.status === 429 ? 'CONTEXT_RATE_LIMITED' : 'CONTEXT_HTTP', `${provider}: HTTP ${res.status}`);
    }
    this.o.logger.debug(line, 'context request');
    return res.json();
  }
}

export const createOnchainSource = (o: OnchainSourceOptions): OnchainSource => new OnchainSource(o);
