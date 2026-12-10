// risk_config validation: a stored version must be complete and internally consistent before the engine uses it.
import { z } from 'zod';
import type { RiskConfig } from '@alpha/db';

const pct = z.number().positive().max(100);
const mult = z.number().min(0).max(1);

export const riskConfigSchema = z.object({
  baseRiskPct: pct, maxRiskPct: pct, heatCapPct: pct, dailyLossR: z.number().positive(), weeklyLossR: z.number().positive(),
  maxNewEntriesPerDay: z.number().int().min(0), maxCostR: z.number().positive(), minStopTicks: z.number().int().min(1),
  minStopPct: z.number().positive(), maxBookShare: z.number().positive().max(1), maxLeverageAlt: z.number().int().min(1),
  maxLeverageMajor: z.number().int().min(1), cardTtlMs: z.number().int().positive(), maxDriftR: z.number().positive(),
  startingEquityUsd: z.string().regex(/^\d+(\.\d+)?$/), maxEntrySlippagePct: z.number().positive(),
  venueMult: mult, familyHalfMult: mult, drawdownMult: mult, drawdownMultPct: pct, reducingDrawdownPct: pct,
  volTargetPct: z.number().positive(), minListingAgeDays: z.number().min(0), maxUnlockPct: z.number().min(0),
  liqStopMultiple: z.number().min(1), maxWorstLossPct: pct, unknownBeta: z.number().min(1), reconMismatchHaltMs: z.number().int().positive(),
  majors: z.array(z.string().min(1)), maxOpenTrades: z.number().int().min(1).nullable(),
}).strict()
  .refine((c) => c.baseRiskPct <= c.maxRiskPct, { message: 'baseRiskPct must not exceed maxRiskPct (the hard cap)' })
  .refine((c) => c.maxRiskPct <= 1, { message: 'maxRiskPct is a hard cap of 1%' })
  .refine((c) => c.dailyLossR <= c.weeklyLossR, { message: 'dailyLossR must not exceed weeklyLossR' })
  .refine((c) => c.drawdownMultPct < c.reducingDrawdownPct, { message: 'the drawdown multiplier must start before REDUCING' });

/** Parse a stored or proposed config; throws with every problem listed. */
export function validateRiskConfig(c: unknown): RiskConfig {
  const r = riskConfigSchema.safeParse(c);
  if (!r.success) throw new Error(`invalid risk_config: ${r.error.issues.map((x) => `${x.path.join('.') || '(config)'}: ${x.message}`).join('; ')}`);
  return r.data as RiskConfig;
}
