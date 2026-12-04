import type { ZodType } from 'zod';

export type ContextBlockKind = 'deriv_agg' | 'news' | 'onchain' | 'unlocks' | 'sentiment';
export type Block<T> = T & { asOf: number; src: string; stale: boolean };

export interface ContextSource<B = unknown> {
  readonly id: string;
  readonly block: ContextBlockKind;
  readonly schema: ZodType<B>; // fixed per block kind, not per source
  readonly maxAgeMs: number;
  fetch(canonical: string, t: number): Promise<Block<B> | null>;
}
