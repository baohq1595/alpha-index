import type { Clock, Config, ContextSource, Logger } from '@alpha/core';
import { buildContextSources, type ContextFactory } from '@alpha/context';
import { createFearGreedSource } from '@alpha/adapter-ctx-fear-greed';

/**
 * CONTEXT_SOURCES names map to ContextSource adapters here, in the composition root only (WP-39). A keyed source
 * (coinalyze, gmgn) reads its own key variable from `env` when it is added.
 */
export const CONTEXT_FACTORIES: Readonly<Record<string, ContextFactory>> = {
  'fear-greed': ({ clock, logger }) => createFearGreedSource({ clock, logger }),
};

export function contextSources(cfg: Pick<Config, 'CONTEXT_SOURCES'>, deps: { clock: Clock; log: Logger; env?: Record<string, string | undefined> }): ContextSource[] {
  return buildContextSources(cfg.CONTEXT_SOURCES, CONTEXT_FACTORIES, { clock: deps.clock, logger: deps.log, env: deps.env ?? process.env });
}
