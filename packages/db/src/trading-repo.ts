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
    });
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

  putRiskConfig(config: RiskConfig, by: string, now: number): number {
    const v = this.riskConfig().version + 1;
    this.db.prepare('INSERT INTO risk_config (version, config_json, changed_by, changed_at) VALUES (?,?,?,?)').run(v, JSON.stringify(config), by, now);
    this.audit(by, 'risk_config.put', { version: v }, now);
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
