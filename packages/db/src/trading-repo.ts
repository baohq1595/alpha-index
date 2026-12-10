import { D, type Decimal, type VenueId } from '@alpha/core';
import { tx, type Db } from './sqlite.ts';

export type TradingState = 'ACTIVE' | 'REDUCING' | 'HALTED';
type Row = Record<string, unknown>;

/** Fee defaults at VIP0 (design: Cost model). Rates are fractions. */
export const DEFAULT_FEES: Array<{ venue: VenueId; liquidity: 'maker' | 'taker'; rate: string; bnbDiscount: number }> = [
  { venue: 'binance-usdm', liquidity: 'maker', rate: '0.0002', bnbDiscount: 0.1 },
  { venue: 'binance-usdm', liquidity: 'taker', rate: '0.0005', bnbDiscount: 0.1 },
  { venue: 'binance-spot', liquidity: 'maker', rate: '0.001', bnbDiscount: 0.25 },
  { venue: 'binance-spot', liquidity: 'taker', rate: '0.001', bnbDiscount: 0.25 },
  // Hyperliquid perps, base tier (docs "Fees", read 6 Dec 2026): taker 0.045%, maker 0.015%; no BNB discount
  { venue: 'hyperliquid', liquidity: 'maker', rate: '0.00015', bnbDiscount: 0 },
  { venue: 'hyperliquid', liquidity: 'taker', rate: '0.00045', bnbDiscount: 0 },
];

/**
 * LLM prices, USD per 1M tokens (R2 step 0). Gemini paid tier, Standard, from ai.google.dev/pricing and the per-model
 * pages read on 3 Dec 2026 (research notes, hyperliquid_gemini_facts.md B1). Output includes thinking tokens.
 * gemini-3.8-flash doubles on 1 Jan 2027, so it has a second dated row. Prices change often: add a dated row, never
 * edit one (llm_calls cost is computed from the row in force at the call).
 */
export const DEFAULT_LLM_PRICES: Array<{ provider: string; model: string; effectiveFrom: number; input: number; cached: number; output: number }> = [
  { provider: 'gemini', model: 'gemini-3.1-flash-lite', effectiveFrom: 0, input: 0.25, cached: 0.025, output: 1.5 },
  { provider: 'gemini', model: 'gemini-3.5-flash-lite', effectiveFrom: 0, input: 0.3, cached: 0.03, output: 2.5 },
  { provider: 'gemini', model: 'gemini-3.8-flash', effectiveFrom: 0, input: 0.75, cached: 0.075, output: 3.75 },
  { provider: 'gemini', model: 'gemini-3.8-flash', effectiveFrom: Date.UTC(2027, 0, 1), input: 1.5, cached: 0.15, output: 7.5 },
  { provider: 'gemini', model: 'gemini-4-hydrogen', effectiveFrom: 0, input: 1.5, cached: 0.075, output: 7.5 },
];

/** Default risk_config v1 (design: Risk engine). Every change is a new version. */
export const DEFAULT_RISK_CONFIG = {
  baseRiskPct: 0.5, maxRiskPct: 1, heatCapPct: 3, dailyLossR: 3, weeklyLossR: 6, maxNewEntriesPerDay: 6,
  maxCostR: 0.15, minStopTicks: 3, minStopPct: 0.3, maxBookShare: 0.1, maxLeverageAlt: 5, maxLeverageMajor: 10,
  cardTtlMs: 600_000, maxDriftR: 0.25, startingEquityUsd: '10000', maxEntrySlippagePct: 0.5,
  // WP-14 (risk engine): multipliers, event-risk and state limits; older stored versions get these defaults
  venueMult: 0.5, familyHalfMult: 0.5, drawdownMult: 0.5, drawdownMultPct: 5, reducingDrawdownPct: 10,
  volTargetPct: 25, minListingAgeDays: 30, maxUnlockPct: 1, liqStopMultiple: 2, unknownBeta: 1.5,
  reconMismatchHaltMs: 300_000, majors: ['BTC', 'ETH'],
  // WP-46 (R5): the largest loss a stop filled at the venue's worst may take, % of equity (Hyperliquid: trigger + 10%)
  maxWorstLossPct: 2,
  // the most positions open on the desk at once; null: no limit (the heat cap and loss limits bound the book)
  maxOpenTrades: null as number | null,
};
export type RiskConfig = typeof DEFAULT_RISK_CONFIG;

/** paper.db / live.db access for the R0 foundations: jobs, audit, fees, risk config and trading state. */
export class TradingRepo {
  constructor(readonly db: Db) {}

  seedDefaults(now: number): void {
    tx(this.db, () => {
      const fee = this.db.prepare('INSERT OR IGNORE INTO fee_schedule (venue, liquidity, rate, bnb_discount, effective_from) VALUES (?,?,?,?,0)');
      for (const f of DEFAULT_FEES) fee.run(f.venue, f.liquidity, f.rate, f.bnbDiscount);
      this.db.prepare('INSERT OR IGNORE INTO risk_config (version, config_json, changed_by, changed_at) VALUES (1,?,?,?)')
        .run(JSON.stringify(DEFAULT_RISK_CONFIG), 'seed', now);
      const price = this.db.prepare('INSERT OR IGNORE INTO llm_prices (provider, model, effective_from, usd_per_m_input, usd_per_m_cached, usd_per_m_output) VALUES (?,?,?,?,?,?)');
      for (const p of DEFAULT_LLM_PRICES) price.run(p.provider, p.model, p.effectiveFrom, p.input, p.cached, p.output);
    });
  }

  /** Add dated price rows (provider profiles carry their own); a row already there is left as it is. */
  addLlmPrices(rows: ReadonlyArray<{ provider: string; model: string; effectiveFrom: number; input: number; cached: number; output: number }>): void {
    const price = this.db.prepare('INSERT OR IGNORE INTO llm_prices (provider, model, effective_from, usd_per_m_input, usd_per_m_cached, usd_per_m_output) VALUES (?,?,?,?,?,?)');
    tx(this.db, () => { for (const p of rows) price.run(p.provider, p.model, p.effectiveFrom, p.input, p.cached, p.output); });
  }

  /** USD per 1M tokens for a provider's model, in force at t; undefined when no row covers it. */
  llmPrice(provider: string, model: string, t: number): { input: number; cached: number; output: number } | undefined {
    const r = this.db.prepare('SELECT usd_per_m_input, usd_per_m_cached, usd_per_m_output FROM llm_prices WHERE provider=? AND model=? AND effective_from<=? ORDER BY effective_from DESC LIMIT 1')
      .get(provider, model, t) as Row | undefined;
    return r && { input: r.usd_per_m_input as number, cached: r.usd_per_m_cached as number, output: r.usd_per_m_output as number };
  }

  /** Fee rate for a venue and liquidity side, effective at t. */
  feeRate(venue: VenueId, liquidity: 'maker' | 'taker', t: number): { rate: Decimal; bnbDiscount: number } | undefined {
    const r = this.db.prepare('SELECT rate, bnb_discount FROM fee_schedule WHERE venue=? AND liquidity=? AND effective_from<=? ORDER BY effective_from DESC LIMIT 1')
      .get(venue, liquidity, t) as Row | undefined;
    return r && { rate: D(r.rate as string), bnbDiscount: r.bnb_discount as number };
  }

  addFee(venue: VenueId, liquidity: 'maker' | 'taker', rate: string, bnbDiscount: number, effectiveFrom: number): void {
    this.db.prepare('INSERT INTO fee_schedule (venue, liquidity, rate, bnb_discount, effective_from) VALUES (?,?,?,?,?)').run(venue, liquidity, rate, bnbDiscount, effectiveFrom);
  }

  riskConfig(): { version: number; config: RiskConfig } {
    const r = this.db.prepare('SELECT version, config_json FROM risk_config ORDER BY version DESC LIMIT 1').get() as Row | undefined;
    if (!r) return { version: 0, config: DEFAULT_RISK_CONFIG };
    return { version: r.version as number, config: { ...DEFAULT_RISK_CONFIG, ...JSON.parse(r.config_json as string) } };
  }

  /** who set the latest risk_config version and when ('seed' = the default written at first start) */
  riskConfigMeta(): { version: number; changedBy: string; changedAt: number } | undefined {
    const r = this.db.prepare('SELECT version, changed_by, changed_at FROM risk_config ORDER BY version DESC LIMIT 1').get() as Row | undefined;
    return r && { version: r.version as number, changedBy: r.changed_by as string, changedAt: r.changed_at as number };
  }

  putRiskConfig(config: RiskConfig, by: string, now: number, detail: Record<string, unknown> = {}): number {
    const v = this.riskConfig().version + 1;
    this.db.prepare('INSERT INTO risk_config (version, config_json, changed_by, changed_at) VALUES (?,?,?,?)').run(v, JSON.stringify(config), by, now);
    this.audit(by, 'risk_config.put', { version: v, ...detail }, now);
    return v;
  }

  tradingState(): TradingState {
    const r = this.db.prepare('SELECT to_state FROM risk_state_log ORDER BY id DESC LIMIT 1').get() as Row | undefined;
    return (r?.to_state as TradingState | undefined) ?? 'ACTIVE';
  }

  setTradingState(to: TradingState, reason: string, actor: string, now: number): void {
    const from = this.tradingState();
    if (from === to) return;
    this.db.prepare('INSERT INTO risk_state_log (from_state, to_state, reason, actor, ts) VALUES (?,?,?,?,?)').run(from, to, reason, actor, now);
  }

  jobOk(job: string, now: number): void {
    this.db.prepare(`INSERT INTO job_runs (job, last_ok_at) VALUES (?,?) ON CONFLICT(job) DO UPDATE SET last_ok_at=excluded.last_ok_at`).run(job, now);
  }

  jobError(job: string, err: string, now: number): void {
    this.db.prepare(`INSERT INTO job_runs (job, last_error, last_error_at) VALUES (?,?,?)
      ON CONFLICT(job) DO UPDATE SET last_error=excluded.last_error, last_error_at=excluded.last_error_at`).run(job, err.slice(0, 500), now);
  }

  jobs(): Array<{ job: string; lastOkAt: number | null; lastError: string | null; lastErrorAt: number | null }> {
    return (this.db.prepare('SELECT * FROM job_runs ORDER BY job').all() as Row[]).map((r) => ({
      job: r.job as string, lastOkAt: (r.last_ok_at as number) ?? null, lastError: (r.last_error as string) ?? null, lastErrorAt: (r.last_error_at as number) ?? null,
    }));
  }

  audit(actor: string, action: string, detail: unknown, now: number): void {
    this.db.prepare('INSERT INTO audit_log (actor, action, detail_json, ts) VALUES (?,?,?,?)').run(actor, action, JSON.stringify(detail ?? null), now);
  }
}
