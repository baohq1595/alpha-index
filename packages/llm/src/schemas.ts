import { z } from 'zod';
import type { JsonSchema } from '@alpha/core';

/**
 * Output schemas of the structured features (WP-22). Cites are refs as the snapshot prints them (`L3f9a21`); code maps
 * them back to full ids with `resolveRef` and renders the prices, so no price ever comes from the model.
 */

const ref = z.string().regex(/^[LE][0-9a-f]{1,16}$/, 'a level or event ref as printed, e.g. L3f9a21');
const reason = z.string().min(1).max(400);

/**
 * Guardian notes, one per setup in the batch (WP-24; guardian@3). The verdict is set by a rule in code
 * (`guardianVerdict`), not by the model: the model explains.
 */
export const GuardianOutput = z.object({
  notes: z.array(z.object({
    tradeId: z.string().min(1),
    /** the refs the reason rests on; may be empty (a funding alert has none), except the invalidation ref rule */
    cites: z.array(ref).max(4),
    reason,
  }).strict()).min(1),
}).strict();
export type GuardianOutput = z.infer<typeof GuardianOutput>;

/** One side of an audit: bull or bear argues from the same snapshot (WP-26). */
export const AuditArgument = z.object({
  stance: z.enum(['bull', 'bear']),
  points: z.array(z.object({ claim: z.string().min(1).max(300), cites: z.array(ref).max(4) }).strict()).min(1).max(5),
  /** the level whose break would prove this side wrong */
  invalidation: z.object({ ref, condition: z.string().min(1).max(200) }).strict(),
}).strict();
export type AuditArgument = z.infer<typeof AuditArgument>;

/** The judge reads both arguments and decides (WP-26). */
export const AuditJudge = z.object({
  lean: z.enum(['long', 'short', 'stand_aside']),
  confidence: z.enum(['low', 'medium', 'high']),
  stronger: z.enum(['bull', 'bear', 'neither']),
  summary: z.string().min(1).max(600),
  cites: z.array(ref).max(6),
}).strict();
export type AuditJudge = z.infer<typeof AuditJudge>;

/** The quarantined news reader's only output (design, "Prompt-injection isolation"; WP-23). */
export const NEWS_EVENT_TYPES = ['listing', 'delisting', 'unlock', 'hack', 'partnership', 'regulatory', 'macro', 'other'] as const;
export const NewsItemOutput = z.object({
  event_type: z.enum(NEWS_EVENT_TYPES),
  sentiment: z.enum(['neg', 'neutral', 'pos']),
  /** universe symbols only; the parser drops anything else */
  entities: z.array(z.string().regex(/^[A-Z0-9]{2,20}$/)).max(10),
}).strict();
export type NewsItemOutput = z.infer<typeof NewsItemOutput>;

/** A chart image read-out (WP-36): prices as printed on the image, checked by code against the snapshot's levels. */
const readPrice = z.string().regex(/^\d{1,12}(\.\d{1,12})?$/, 'a plain decimal string, e.g. 98450.5');
export const CHART_LINE_KINDS = ['support', 'resistance', 'entry', 'stop', 'target', 'zone_top', 'zone_bottom', 'other'] as const;
export const ChartReading = z.object({
  symbol_seen: z.string().max(30).nullable(),
  timeframe_seen: z.string().max(10).nullable(),
  last_price: readPrice.nullable(),
  lines: z.array(z.object({
    price: readPrice,
    what: z.enum(CHART_LINE_KINDS),
    ref: z.string().regex(/^L[0-9a-f]{1,16}$/).nullable(),
    note: z.string().max(160),
  }).strict()).max(12),
  notes: z.string().max(600),
}).strict();
export type ChartReading = z.infer<typeof ChartReading>;

/** The JSON Schema a provider gets for a Zod schema (no `$schema` key: Gemini's responseJsonSchema rejects it). */
export function jsonSchemaOf(schema: z.ZodType): JsonSchema {
  const { $schema: _drop, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>;
  return rest;
}
