import { describe, expect, it } from 'vitest';
import { FrozenFamilyError } from '@alpha/db';
import { applyKillRuleStatus, changeFamilyStatus, FamilyTransitionError, KILL_RULE_ACTOR, registerFamilies, transitionAllowed, validateFamily } from '../src/index.ts';
import { breakoutFamily, signalRepo } from './helpers.ts';

describe('family versions', () => {
  it('a new version starts in research and adds one trial; re-registering the same definition changes nothing', () => {
    const repo = signalRepo();
    expect(registerFamilies(repo, [breakoutFamily()], 1)).toEqual([{ version: 'breakout@1.0.0', created: true, nTrials: 1 }]);
    expect(registerFamilies(repo, [breakoutFamily()], 2)).toEqual([{ version: 'breakout@1.0.0', created: false, nTrials: 1 }]);
    const v = repo.version('breakout@1.0.0')!;
    expect(v.status).toBe('research');
    expect(v.analysisVersion).toBe('analysis@1.0.0');
    expect(JSON.parse(v.definitionJson).params).toEqual({ minBars: 20 });
  });

  it('every parameter variant is a new version and counts as a trial', () => {
    const repo = signalRepo();
    registerFamilies(repo, [breakoutFamily(), breakoutFamily('breakout@1.1.0', { minBars: 30 })], 1);
    expect(repo.nTrials('breakout')).toBe(2);
  });

  it('variants tried while designing a version count as trials when it is registered, once', () => {
    const repo = signalRepo();
    const f = { ...breakoutFamily(), designTrials: 3 };
    expect(registerFamilies(repo, [f], 1)).toEqual([{ version: 'breakout@1.0.0', created: true, nTrials: 3 }]);
    expect(registerFamilies(repo, [f], 2)).toEqual([{ version: 'breakout@1.0.0', created: false, nTrials: 3 }]);
    registerFamilies(repo, [breakoutFamily('breakout@1.1.0', { minBars: 30 })], 3);
    expect(repo.nTrials('breakout')).toBe(4);
    expect(validateFamily({ ...breakoutFamily(), designTrials: 0 })).toEqual(['designTrials must be an integer >= 1']);
  });

  it('a changed definition under an existing version is refused (frozen)', () => {
    const repo = signalRepo();
    registerFamilies(repo, [breakoutFamily()], 1);
    expect(() => registerFamilies(repo, [breakoutFamily('breakout@1.0.0', { minBars: 21 })], 2)).toThrow(FrozenFamilyError);
    expect(repo.nTrials('breakout')).toBe(1);
  });

  it('validates the definition', () => {
    const f = breakoutFamily();
    expect(validateFamily(f)).toEqual([]);
    expect(validateFamily({ ...f, version: 'breakout-1' })).toHaveLength(1);
    expect(validateFamily({ ...f, version: 'other@1.0.0' })[0]).toMatch(/does not start with the id/);
    expect(validateFamily({ ...f, analysisVersion: 'latest' })[0]).toMatch(/analysisVersion/);
    expect(validateFamily({ ...f, timeframes: [] })[0]).toMatch(/timeframes/);
    expect(validateFamily({ ...f, exitTemplate: { stop: { atrMult: 0 }, targets: [{ r: -1 }], maxHoldBars: 1.5 } })).toHaveLength(3);
    expect(() => registerFamilies(signalRepo(), [f, f], 1)).toThrow(/listed twice/);
  });
});

describe('family lifecycle', () => {
  it('follows the allowed moves and audits each change', () => {
    const repo = signalRepo();
    registerFamilies(repo, [breakoutFamily()], 1);
    expect(() => changeFamilyStatus(repo, 'breakout@1.0.0', 'live', 'owner', 'skip the gate', 2)).toThrow(FamilyTransitionError);
    changeFamilyStatus(repo, 'breakout@1.0.0', 'paper', 'owner', 'start paper', 3);
    changeFamilyStatus(repo, 'breakout@1.0.0', 'live_half', 'owner', 'gate passed', 4);
    changeFamilyStatus(repo, 'breakout@1.0.0', 'killed', 'system', 'kill rule', 5);
    expect(() => changeFamilyStatus(repo, 'breakout@1.0.0', 'paper', 'owner', 'revive', 6)).toThrow(/killed → paper/);
    const v = repo.version('breakout@1.0.0')!;
    expect(v.status).toBe('killed');
    expect(v.statusChangedAt).toBe(5);
    const audit = repo.db.prepare("SELECT detail_json FROM audit_log WHERE action='family.status' ORDER BY id").all() as Array<{ detail_json: string }>;
    expect(audit.map((a) => JSON.parse(a.detail_json).to)).toEqual(['paper', 'live_half', 'killed']);
  });

  it('lets the owner pause a paper version and put it back on paper', () => {
    const repo = signalRepo();
    registerFamilies(repo, [breakoutFamily()], 1);
    changeFamilyStatus(repo, 'breakout@1.0.0', 'paper', 'owner', 'start paper', 2);
    changeFamilyStatus(repo, 'breakout@1.0.0', 'paused', 'owner', 'replaced by a newer version', 3);
    expect(repo.version('breakout@1.0.0')!.status).toBe('paused');
    changeFamilyStatus(repo, 'breakout@1.0.0', 'paper', 'owner', 'back on paper', 4);
    expect(repo.version('breakout@1.0.0')!.status).toBe('paper');
  });
  it('live → live_half is a kill-rule move only (risk halved), audited under the ledger actor', () => {
    const repo = signalRepo();
    registerFamilies(repo, [breakoutFamily()], 1);
    repo.setStatus('breakout@1.0.0', 'live', 'test', 'setup', 2);
    expect(transitionAllowed('live', 'live_half')).toBe(false);
    expect(transitionAllowed('live', 'live_half', true)).toBe(true);
    expect(() => changeFamilyStatus(repo, 'breakout@1.0.0', 'live_half', 'owner', 'halve', 3)).toThrow(/live → live_half/);
    applyKillRuleStatus(repo, 'breakout@1.0.0', 'live_half', 'daily Sharpe 0.40× the backtest', 4);
    expect(repo.version('breakout@1.0.0')!.status).toBe('live_half');
    const a = repo.db.prepare("SELECT actor, detail_json FROM audit_log WHERE action='family.status' ORDER BY id DESC LIMIT 1").get() as { actor: string; detail_json: string };
    expect(a.actor).toBe(KILL_RULE_ACTOR);
    expect(JSON.parse(a.detail_json)).toEqual({ version: 'breakout@1.0.0', from: 'live', to: 'live_half', reason: 'daily Sharpe 0.40× the backtest' });
    // the owner-allowed moves stay open to the kill rules; nothing else does
    applyKillRuleStatus(repo, 'breakout@1.0.0', 'paused', 'drawdown', 5);
    expect(() => applyKillRuleStatus(repo, 'breakout@1.0.0', 'live', 'no', 6)).toThrow(FamilyTransitionError);
  });
});
