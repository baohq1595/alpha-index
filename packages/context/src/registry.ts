import { AppError, CONTEXT_BLOCK_SCHEMAS, type Clock, type ContextSource, type Logger, type OnchainTokenRef } from '@alpha/core';

/** What a source adapter may use; each adapter reads its own key variable from the env it is given. */
export interface ContextDeps {
  clock: Clock;
  logger: Logger;
  env: Readonly<Record<string, string | undefined>>;
  /** the chain and contract of a coin (from the Alpha token list), for on-chain sources */
  tokenOf?: (canonical: string) => OnchainTokenRef | undefined;
}

export type ContextFactory = (deps: ContextDeps) => ContextSource;

/**
 * Build the sources named in CONTEXT_SOURCES, in that order (the order is the read preference when two sources give
 * the same block). The composition root owns the name → adapter map, so this package never imports an adapter.
 * Unknown names, duplicate ids and a schema that is not its block kind's stop startup.
 */
export function buildContextSources(names: readonly string[], factories: Readonly<Record<string, ContextFactory>>, deps: ContextDeps): ContextSource[] {
  const out: ContextSource[] = [];
  for (const name of names) {
    const make = factories[name];
    if (!make) throw new AppError('CONFIG_INVALID', `CONTEXT_SOURCES: no adapter for "${name}" (known: ${Object.keys(factories).sort().join(', ') || 'none'})`);
    const src = make(deps);
    if (out.some((s) => s.id === src.id)) throw new AppError('CONFIG_INVALID', `CONTEXT_SOURCES: source id "${src.id}" is listed twice`);
    const kindSchema = CONTEXT_BLOCK_SCHEMAS[src.block];
    if (kindSchema && src.schema !== kindSchema) throw new AppError('CONFIG_INVALID', `context source "${src.id}": its schema is not the ${src.block} block schema`);
    out.push(src);
  }
  return out;
}
