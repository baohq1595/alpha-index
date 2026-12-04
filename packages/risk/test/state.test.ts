import { describe, expect, it } from 'vitest';
import { DEFAULT_RISK_CONFIG, openDb, TradingRepo } from '@alpha/db';
import { RiskStateStore, transition } from '../src/index.ts';

const C = DEFAULT_RISK_CONFIG;

describe('trading states', () => {
  it('follows the design table', () => {
    const active = { state: 'ACTIVE' as const, reason: 'start' as const };
    expect(transition(active, { kind: 'drawdown', drawdownPct: 9.9 }, C).state).toBe('ACTIVE');
    const dd = transition(active, { kind: 'drawdown', drawdownPct: 10 }, C);
    expect(dd).toMatchObject({ state: 'REDUCING', reason: 'drawdown', changed: true });
    expect(transition(dd, { kind: 'resume', cleanReconciliation: false }, C)).toMatchObject({ state: 'ACTIVE', reason: 'resume' });

    const loss = transition(active, { kind: 'loss_limit', period: 'weekly' }, C);
    expect(transition(loss, { kind: 'resume', cleanReconciliation: true }, C)).toMatchObject({ state: 'REDUCING', changed: false, refused: expect.stringMatching(/weekly/) });
    expect(transition(loss, { kind: 'loss_period_end', period: 'daily' }, C).state).toBe('REDUCING');
    expect(transition(loss, { kind: 'loss_period_end', period: 'weekly' }, C).state).toBe('ACTIVE');

    expect(transition(active, { kind: 'halt' }, C)).toMatchObject({ state: 'REDUCING', reason: 'halt' });
    expect(transition(active, { kind: 'recon_mismatch', unresolvedMs: 299_999 }, C).state).toBe('ACTIVE');
    const halted = transition(loss, { kind: 'recon_mismatch', unresolvedMs: 300_000 }, C);
    expect(halted).toMatchObject({ state: 'HALTED', reason: 'recon_mismatch' });
    expect(transition(halted, { kind: 'resume', cleanReconciliation: false }, C)).toMatchObject({ state: 'HALTED', refused: expect.stringMatching(/reconciliation/) });
    expect(transition(halted, { kind: 'resume', cleanReconciliation: true }, C).state).toBe('ACTIVE');
  });

  it('stores transitions with their reason and actor, and audits every event', () => {
    const repo = new TradingRepo(openDb(':memory:', 'trading'));
    const store = new RiskStateStore(repo);
    expect(store.current()).toEqual({ state: 'ACTIVE', reason: 'start' });
    store.apply({ kind: 'loss_limit', period: 'daily' }, 'risk-job', 1_000, C, 'lost 3.1 R today');
    expect(store.current()).toEqual({ state: 'REDUCING', reason: 'loss_daily' });
    expect(repo.tradingState()).toBe('REDUCING');
    const refused = store.apply({ kind: 'resume', cleanReconciliation: true }, 'owner', 2_000, C);
    expect(refused.refused).toMatch(/daily/);
    store.apply({ kind: 'panic' }, 'owner', 3_000, C);
    expect(store.current()).toEqual({ state: 'HALTED', reason: 'panic' });
    const log = repo.db.prepare('SELECT from_state, to_state, reason, actor FROM risk_state_log ORDER BY id').all();
    expect(log).toEqual([
      { from_state: 'ACTIVE', to_state: 'REDUCING', reason: 'loss_daily: lost 3.1 R today', actor: 'risk-job' },
      { from_state: 'REDUCING', to_state: 'HALTED', reason: 'panic', actor: 'owner' },
    ]);
    expect((repo.db.prepare("SELECT count(*) n FROM audit_log WHERE action='risk_state.event'").get() as { n: number }).n).toBe(3);
  });
});
