import type { Clock, Config, ContextSource, Logger, OnchainTokenRef } from '@alpha/core';
import type { AlphaTokenRow } from '@alpha/db';
import { buildContextSources, type ContextFactory } from '@alpha/context';
import { createFearGreedSource } from '@alpha/adapter-ctx-fear-greed';
import { createOnchainSource } from '@alpha/adapter-ctx-onchain';

/**
 * CONTEXT_SOURCES names map to ContextSource adapters here, in the composition root only (WP-39). A keyed source
 * (coinalyze, gmgn) reads its own key variable from `env` when it is added.
 */
export const CONTEXT_FACTORIES: Readonly<Record<string, ContextFactory>> = {
  'fear-greed': ({ clock, logger }) => createFearGreedSource({ clock, logger }),
  // WP-37: keyless; a coin with no known contract gets no block
  onchain: ({ clock, logger, tokenOf }) => createOnchainSource({ clock, logger, tokenOf: tokenOf ?? (() => undefined) }),
};

const baseOf = (venueSymbol: string | null) => (venueSymbol ? venueSymbol.toUpperCase().replace(/USDT$/, '').replace(/^1000000|^1000/, '') : null);

/** An Alpha token row → the ref an on-chain source reads (null without a contract). */
export const tokenRef = (r: Pick<AlphaTokenRow, 'chain' | 'contract' | 'liquidityUsd' | 'holders'>): OnchainTokenRef | undefined =>
  r.contract ? { chain: r.chain, contract: r.contract, venueLiquidityUsd: r.liquidityUsd, venueHolders: r.holders } : undefined;

/**
 * A desk coin (canonical) → its chain and contract, from the Alpha token list (WP-37). Only a token the Alpha watch
 * linked to a spot or perp market of that coin counts: a bare symbol match could be another token with the same
 * ticker. Several links (an old and a new token): the live one, then the most liquid.
 */
export function tokenResolver(rows: () => readonly AlphaTokenRow[]): (canonical: string) => OnchainTokenRef | undefined {
  return (canonical) => {
    const c = canonical.toUpperCase();
    const hits = rows().filter((r) => r.contract && !r.stock && (baseOf(r.perpSymbol) === c || baseOf(r.spotSymbol) === c));
    hits.sort((a, b) => Number(b.live) - Number(a.live) || Number(b.liquidityUsd ?? 0) - Number(a.liquidityUsd ?? 0));
    return hits[0] ? tokenRef(hits[0]) : undefined;
  };
}

export function contextSources(
  cfg: Pick<Config, 'CONTEXT_SOURCES'>,
  deps: { clock: Clock; log: Logger; env?: Record<string, string | undefined>; tokenOf?: (canonical: string) => OnchainTokenRef | undefined },
): ContextSource[] {
  return buildContextSources(cfg.CONTEXT_SOURCES, CONTEXT_FACTORIES, { clock: deps.clock, logger: deps.log, env: deps.env ?? process.env, tokenOf: deps.tokenOf });
}
