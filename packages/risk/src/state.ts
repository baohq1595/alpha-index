// Trading states (design: Risk engine → Trading states): a pure transition function and a small store over
// risk_state_log. In REDUCING and HALTED, exits, stop moves toward safety and reduce-only orders are always allowed.
import type { RiskConfig, TradingRepo, TradingState } from '@alpha/db';

export type StateReason =
  | 'start' | 'resume' | 'loss_period_end' // → ACTIVE
  | 'drawdown' | 'loss_daily' | 'loss_weekly' | 'halt' // → REDUCING
  | 'panic' | 'ban_418' | 'recon_mismatch' | 'non_usdt_collateral'; // → HALTED

export interface RiskState {
  state: TradingState;
  reason: StateReason;
}

export type StateEvent =
  | { kind: 'drawdown'; drawdownPct: number } // equity this far below its peak, in % (positive)
  | { kind: 'loss_limit'; period: 'daily' | 'weekly' }
  | { kind: 'loss_period_end'; period: 'daily' | 'weekly' }
  | { kind: 'halt' } // /halt
  | { kind: 'resume'; cleanReconciliation: boolean } // /resume
  | { kind: 'panic' } // /panic
  | { kind: 'ban_418' }
  | { kind: 'recon_mismatch'; unresolvedMs: number }
  | { kind: 'non_usdt_collateral' };

export interface Transition extends RiskState {
  changed: boolean;
  /** why an owner command did nothing */
  refused?: string;
}

const to = (state: TradingState, reason: StateReason, from: RiskState): Transition => ({ state, reason, changed: state !== from.state || reason !== from.reason });
const stay = (s: RiskState, refused?: string): Transition => ({ ...s, changed: false, ...(refused ? { refused } : {}) });

export function transition(s: RiskState, e: StateEvent, c: Pick<RiskConfig, 'reducingDrawdownPct' | 'reconMismatchHaltMs'>): Transition {
  switch (e.kind) {
    case 'panic':
    case 'ban_418':
    case 'non_usdt_collateral':
      return s.state === 'HALTED' ? stay(s) : to('HALTED', e.kind, s);
    case 'recon_mismatch':
      return e.unresolvedMs >= c.reconMismatchHaltMs && s.state !== 'HALTED' ? to('HALTED', 'recon_mismatch', s) : stay(s);
    case 'drawdown':
      return s.state === 'ACTIVE' && e.drawdownPct >= c.reducingDrawdownPct ? to('REDUCING', 'drawdown', s) : stay(s);
    case 'loss_limit':
      return s.state === 'ACTIVE' ? to('REDUCING', e.period === 'daily' ? 'loss_daily' : 'loss_weekly', s) : stay(s);
    case 'halt':
      return s.state === 'ACTIVE' ? to('REDUCING', 'halt', s) : stay(s);
    case 'loss_period_end':
      return s.state === 'REDUCING' && s.reason === (e.period === 'daily' ? 'loss_daily' : 'loss_weekly') ? to('ACTIVE', 'loss_period_end', s) : stay(s);
    case 'resume':
      if (s.state === 'ACTIVE') return stay(s);
      if (s.state === 'HALTED') return e.cleanReconciliation ? to('ACTIVE', 'resume', s) : stay(s, 'resume from HALTED needs a clean reconciliation first');
      if (s.reason === 'loss_daily' || s.reason === 'loss_weekly') return stay(s, `the ${s.reason === 'loss_daily' ? 'daily' : 'weekly'} loss limit lifts when the period ends`);
      return to('ACTIVE', 'resume', s);
  }
}

export type TradeAction = 'new_entry' | 'exit' | 'reduce_only' | 'stop_toward_safety' | 'stop_away';

/** what a state permits: new entries and loosening a stop only when ACTIVE; protective actions always */
export function allows(state: TradingState, action: TradeAction): boolean {
  if (action === 'new_entry' || action === 'stop_away') return state === 'ACTIVE';
  return true;
}

/** the reason column of risk_state_log starts with the reason code; anything after it is free text */
const parseReason = (text: string | undefined): StateReason => (text?.split(/[\s:]/)[0] as StateReason | undefined) || 'start';

/** The state store: the latest risk_state_log row, and transitions written with who caused them. */
export class RiskStateStore {
  constructor(private readonly trading: TradingRepo) {}

  current(): RiskState {
    const r = this.trading.db.prepare('SELECT to_state, reason FROM risk_state_log ORDER BY id DESC LIMIT 1').get() as { to_state: TradingState; reason: string } | undefined;
    return r ? { state: r.to_state, reason: parseReason(r.reason) } : { state: 'ACTIVE', reason: 'start' };
  }

  apply(e: StateEvent, actor: string, now: number, config: RiskConfig, note?: string): Transition {
    const from = this.current();
    const t = transition(from, e, config);
    if (t.changed) this.trading.setTradingState(t.state, note ? `${t.reason}: ${note}` : t.reason, actor, now);
    this.trading.audit(actor, 'risk_state.event', { event: e, from, to: { state: t.state, reason: t.reason }, refused: t.refused ?? null }, now);
    return t;
  }
}
