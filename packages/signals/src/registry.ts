// Family versions: registration (frozen definitions, n_trials) and the lifecycle (design: Family lifecycle).
import type { FamilyStatus, SignalRepo } from '@alpha/db';
import { canonicalJson } from '@alpha/snapshot';
import type { SignalFamily } from './types.ts';

const VERSION_RE = /^([a-z][a-z0-9_]*)@(\d+)\.(\d+)\.(\d+)$/;

/** Problems with a family definition; empty when it is valid. */
export function validateFamily(f: SignalFamily<unknown>): string[] {
  const errs: string[] = [];
  const m = VERSION_RE.exec(f.version);
  if (!m) errs.push(`version '${f.version}' is not '<id>@<major>.<minor>.<patch>'`);
  else if (m[1] !== f.id) errs.push(`version '${f.version}' does not start with the id '${f.id}'`);
  if (!f.timeframes.length) errs.push('timeframes is empty');
  if (new Set(f.timeframes).size !== f.timeframes.length) errs.push('timeframes has duplicates');
  if (!/^analysis@\d+\.\d+\.\d+$/.test(f.analysisVersion)) errs.push(`analysisVersion '${f.analysisVersion}' is not 'analysis@x.y.z'`);
  const t = f.exitTemplate;
  if (typeof t.stop === 'object' && !(t.stop.atrMult > 0)) errs.push('exitTemplate.stop.atrMult must be > 0');
  for (const x of t.targets) if (typeof x === 'object' && !(x.r > 0)) errs.push('exitTemplate target r must be > 0');
  if (t.trail && !(t.trail.atrMult > 0)) errs.push('exitTemplate.trail.atrMult must be > 0');
  if (t.maxHoldBars !== undefined && !(Number.isInteger(t.maxHoldBars) && t.maxHoldBars > 0)) errs.push('exitTemplate.maxHoldBars must be a positive integer');
  if (f.patterns !== undefined) {
    if (!f.patterns.length) errs.push('patterns is empty (omit it to read no patterns)');
    for (const p of f.patterns) if (!/^CDL[A-Z0-9]+$/.test(p)) errs.push(`pattern '${p}' is not a TA-Lib CDL* name`);
    if (new Set(f.patterns).size !== f.patterns.length) errs.push('patterns has duplicates');
  }
  if (f.designTrials !== undefined && !(Number.isInteger(f.designTrials) && f.designTrials >= 1)) errs.push('designTrials must be an integer >= 1');
  return errs;
}

/** The frozen part of a family: everything that changes its signals. Code changes to `evaluate` need a version bump too. */
export function familyDefinition(f: SignalFamily<unknown>): string {
  return canonicalJson({
    id: f.id, version: f.version, universe: f.universe, timeframes: f.timeframes, analysisVersion: f.analysisVersion,
    params: f.params, exitTemplate: f.exitTemplate,
    // only when listed, so every version frozen before WP-51 keeps its stored definition
    ...(f.patterns ? { patterns: [...f.patterns].sort() } : {}),
  });
}

/**
 * Register every family version (new ones start in `research`; each adds its `designTrials`, default 1, to the
 * family's n_trials). Throws on an invalid or changed definition.
 */
export function registerFamilies(repo: SignalRepo, families: readonly SignalFamily<unknown>[], now: number): Array<{ version: string; created: boolean; nTrials: number }> {
  const seen = new Set<string>();
  return families.map((f) => {
    const errs = validateFamily(f);
    if (errs.length) throw new Error(`family ${f.version}: ${errs.join('; ')}`);
    if (seen.has(f.version)) throw new Error(`family ${f.version} is listed twice`);
    seen.add(f.version);
    const r = repo.registerVersion({
      familyId: f.id, description: f.description, versionId: f.version, definitionJson: familyDefinition(f),
      universe: f.universe, analysisVersion: f.analysisVersion, trials: f.designTrials ?? 1,
    }, now);
    return { version: f.version, ...r };
  });
}

/**
 * Allowed moves (design: Family lifecycle). Who may make them: `research→paper`, `live→paper` and `paused→live_half` are
 * owner moves; `paper→live_half` needs the promotion gate (WP-18) and the owner; moves to `paused`/`killed` come from
 * the kill rules (WP-18) or the owner. `killed` is final for that version. Added 7 Dec 2026 (owner, to replace a paper
 * version by a newer one: one position per instrument across families): `paper→paused` and `paused→paper`, owner moves.
 */
export const TRANSITIONS: Readonly<Record<FamilyStatus, readonly FamilyStatus[]>> = {
  research: ['paper'],
  paper: ['live_half', 'paused'],
  live_half: ['live', 'paused', 'killed'],
  live: ['paused', 'killed', 'paper'],
  paused: ['live_half', 'killed', 'paper'],
  killed: [],
};

/**
 * Moves only the kill rules make (design: "live Sharpe < 0.5× backtest → risk halved"): `live → live_half`. The owner
 * cannot make them; a live family the owner wants smaller goes to `paper` or `paused` (open item 11, Dec 2026).
 */
export const KILL_RULE_TRANSITIONS: Readonly<Partial<Record<FamilyStatus, readonly FamilyStatus[]>>> = {
  live: ['live_half'],
};

/** the actor name the ledger job's kill-rule moves are recorded under (audit rows) */
export const KILL_RULE_ACTOR = 'ledger';

export class FamilyTransitionError extends Error {
  readonly code = 'FAMILY_TRANSITION';
  constructor(version: string, from: FamilyStatus, to: FamilyStatus) {
    super(`family ${version}: ${from} → ${to} is not allowed`);
    this.name = 'FamilyTransitionError';
  }
}

/** Is `from → to` allowed; `killRule` also allows the moves only the kill rules make. */
export function transitionAllowed(from: FamilyStatus, to: FamilyStatus, killRule = false): boolean {
  return TRANSITIONS[from].includes(to) || (killRule && (KILL_RULE_TRANSITIONS[from]?.includes(to) ?? false));
}

export function changeFamilyStatus(repo: SignalRepo, version: string, to: FamilyStatus, actor: string, reason: string, now: number): void {
  const v = repo.version(version);
  if (!v) throw new Error(`unknown family version ${version}`);
  if (!transitionAllowed(v.status, to)) throw new FamilyTransitionError(version, v.status, to);
  repo.setStatus(version, to, actor, reason, now);
}

/**
 * A status change made by a kill rule (the daily ledger job): every owner-allowed move plus the kill-rule-only ones
 * (`live → live_half`). Recorded under KILL_RULE_ACTOR with the reasons, like any status change (audit row).
 */
export function applyKillRuleStatus(repo: SignalRepo, version: string, to: FamilyStatus, reason: string, now: number): void {
  const v = repo.version(version);
  if (!v) throw new Error(`unknown family version ${version}`);
  if (!transitionAllowed(v.status, to, true)) throw new FamilyTransitionError(version, v.status, to);
  repo.setStatus(version, to, KILL_RULE_ACTOR, reason, now);
}
