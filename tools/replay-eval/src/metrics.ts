// Scores and gates of a replay-eval run (WP-28; design "Testing strategy"). Pure functions over what the run recorded.
import { REF_LABELS, type RefLabel } from './labels.ts';

/** one parse of one model answer (a retry is a second attempt) */
export interface Attempt {
  suite: string;
  outcome: 'ok' | 'schema' | 'rule' | 'numbers';
  /** numbers in the answer's free text, and those the checker found nowhere in the input */
  emitted: number;
  bad: number;
  /** the checker's message on a failed attempt, and the start of the answer it rejected */
  error?: string;
  answer?: string;
}

/** one run of a feature: an answer (llm) or the template */
export interface Final { suite: string; source: 'llm' | 'template'; reason?: string }

/** one guardian verdict for one item and repeat; null when the run fell back to the template */
export interface GuardianObs { itemId: string; kinds: string[]; label: RefLabel; rep: number; verdict: RefLabel | null }

export interface JudgeObs { auditId: string; order: 'bull_first' | 'bear_first'; rep: number; stronger: 'bull' | 'bear' | 'neither' | null; lean: string | null }

export interface ChatObs { rep: number; question: number; toolCalls: number; source: string }

/** classes with fewer items than this are reported and flagged, not gated */
export const MIN_CLASS_ITEMS = 300;

/** the most common failure messages per suite (ids and numbers folded so the same failure counts once) */
export function topErrors(attempts: readonly Attempt[], n = 5): Record<string, Array<{ error: string; count: number }>> {
  const out: Record<string, Map<string, number>> = {};
  for (const a of attempts) {
    if (!a.error) continue;
    const key = a.error.replace(/\b(trd|L|E)[0-9A-Za-z_]{5,}\b/g, '$1…').replace(/\d+(\.\d+)?/g, 'N').slice(0, 200);
    const m = (out[a.suite] ??= new Map());
    m.set(key, (m.get(key) ?? 0) + 1);
  }
  return Object.fromEntries(Object.entries(out).map(([s, m]) => [s, [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([error, count]) => ({ error, count }))]));
}

export interface SuiteScore { attempts: number; schemaFail: number; ruleFail: number; numberFail: number; emitted: number; bad: number; runs: number; passed: number; passRate: number; ruleFollow: number; badNumberRate: number }

export function suiteScores(attempts: readonly Attempt[], finals: readonly Final[]): Record<string, SuiteScore> {
  const out: Record<string, SuiteScore> = {};
  const suites = [...new Set([...attempts.map((a) => a.suite), ...finals.map((f) => f.suite)])].sort();
  for (const s of suites) {
    const a = attempts.filter((x) => x.suite === s);
    const f = finals.filter((x) => x.suite === s);
    const ruleFail = a.filter((x) => x.outcome === 'rule').length;
    const checked = a.filter((x) => x.outcome !== 'schema').length;
    const emitted = sum(a.map((x) => x.emitted));
    const bad = sum(a.map((x) => x.bad));
    const passed = f.filter((x) => x.source === 'llm').length;
    out[s] = {
      attempts: a.length, schemaFail: a.filter((x) => x.outcome === 'schema').length, ruleFail, numberFail: a.filter((x) => x.outcome === 'numbers').length,
      emitted, bad, runs: f.length, passed,
      passRate: ratio(passed, f.length), ruleFollow: 1 - ratio(ruleFail, checked), badNumberRate: ratio(bad, emitted),
    };
  }
  return out;
}

export interface ClassScore { items: number; obs: number; accuracy: number; recall: Record<RefLabel, number | null>; n: Record<RefLabel, number> }

export interface GuardianScore {
  byClass: Record<string, ClassScore>;
  byLabel: Record<RefLabel, { obs: number; recall: number }>;
  /** rows: reference label; columns: verdict (or "none" for the template) */
  confusion: Record<RefLabel, Record<RefLabel | 'none', number>>;
  accuracy: number;
  /** items whose repeats all gave the same verdict, among items with at least two answered repeats */
  seedAgreement: number;
  agreementItems: number;
}

/** accuracy = verdict equals the reference label, over every (item, repeat); a template counts as wrong */
export function guardianScores(obs: readonly GuardianObs[]): GuardianScore {
  const zero = <T>(v: () => T) => Object.fromEntries(REF_LABELS.map((l) => [l, v()])) as Record<RefLabel, T>;
  const confusion = zero(() => ({ ...zero(() => 0), none: 0 }) as Record<RefLabel | 'none', number>);
  for (const o of obs) confusion[o.label][o.verdict ?? 'none']++;
  const score = (xs: readonly GuardianObs[]): ClassScore => {
    const n = zero(() => 0);
    const hit = zero(() => 0);
    for (const o of xs) {
      n[o.label]++;
      if (o.verdict === o.label) hit[o.label]++;
    }
    return {
      items: new Set(xs.map((o) => o.itemId)).size, obs: xs.length,
      accuracy: ratio(sum(Object.values(hit)), xs.length),
      recall: Object.fromEntries(REF_LABELS.map((l) => [l, n[l] ? hit[l] / n[l] : null])) as Record<RefLabel, number | null>, n,
    };
  };
  const classes = [...new Set(obs.flatMap((o) => o.kinds))].sort();
  const byItem = new Map<string, (RefLabel | null)[]>();
  for (const o of obs) byItem.set(o.itemId, [...(byItem.get(o.itemId) ?? []), o.verdict]);
  const answered = [...byItem.values()].map((v) => v.filter((x): x is RefLabel => x !== null)).filter((v) => v.length >= 2);
  return {
    byClass: Object.fromEntries(classes.map((c) => [c, score(obs.filter((o) => o.kinds.includes(c)))])),
    byLabel: Object.fromEntries(REF_LABELS.map((l) => {
      const xs = obs.filter((o) => o.label === l);
      return [l, { obs: xs.length, recall: ratio(xs.filter((o) => o.verdict === l).length, xs.length) }];
    })) as Record<RefLabel, { obs: number; recall: number }>,
    confusion,
    accuracy: ratio(obs.filter((o) => o.verdict === o.label).length, obs.length),
    seedAgreement: ratio(answered.filter((v) => v.every((x) => x === v[0])).length, answered.length),
    agreementItems: answered.length,
  };
}

export interface JudgeScore { audits: number; flipRate: number; flips: number; compared: number; seedAgreement: number; agreementAudits: number }

/** a flip: the most common "stronger" answer differs between the two argument orders */
export function judgeScores(obs: readonly JudgeObs[]): JudgeScore {
  const ids = [...new Set(obs.map((o) => o.auditId))];
  let flips = 0;
  let compared = 0;
  let agree = 0;
  let agreementAudits = 0;
  for (const id of ids) {
    const a = obs.filter((o) => o.auditId === id && o.order === 'bull_first' && o.stronger).map((o) => o.stronger!);
    const b = obs.filter((o) => o.auditId === id && o.order === 'bear_first' && o.stronger).map((o) => o.stronger!);
    if (a.length && b.length) {
      compared++;
      if (mode(a) !== mode(b)) flips++;
    }
    if (a.length >= 2) {
      agreementAudits++;
      if (a.every((x) => x === a[0])) agree++;
    }
  }
  return { audits: ids.length, flipRate: ratio(flips, compared), flips, compared, seedAgreement: ratio(agree, agreementAudits), agreementAudits };
}

export interface ChatScore { answers: number; toolCalls: number; toolCallsPerAnswer: number }

export function chatScores(obs: readonly ChatObs[]): ChatScore {
  const answered = obs.filter((o) => o.source === 'llm');
  const toolCalls = sum(answered.map((o) => o.toolCalls));
  return { answers: answered.length, toolCalls, toolCallsPerAnswer: ratio(toolCalls, answered.length) };
}

export interface Report {
  runId: string;
  setVersion: string;
  models: Record<string, string>;
  repeats: number;
  spentUsd: number;
  stopped: string | null;
  suites: Record<string, SuiteScore>;
  /** every provider call by feature and outcome; cutOff: answers that filled the output cap (thinking included) */
  calls: Record<string, Record<string, number>>;
  errors?: Record<string, Array<{ error: string; count: number }>>;
  guardian?: GuardianScore;
  judge?: JudgeScore;
  chat?: ChatScore;
}

export interface Gate { name: string; status: 'pass' | 'fail' | 'baseline' | 'flag' | 'skip'; value: string; limit: string }

export interface CallRow { feature: string; outcome: string; output_tokens: number | null; reasoning_tokens: number | null }

/** calls by feature and outcome, plus the answers cut off at the output cap (they fail without a retry) */
export function callOutcomes(rows: readonly CallRow[], maxOutput: (feature: string) => number): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const r of rows) {
    const f = (out[r.feature] ??= {});
    f[r.outcome] = (f[r.outcome] ?? 0) + 1;
    if (r.outcome === 'schema_fail' && (r.output_tokens ?? 0) + (r.reasoning_tokens ?? 0) >= 0.98 * maxOutput(r.feature)) f.cutOff = (f.cutOff ?? 0) + 1;
  }
  return out;
}

const pp = (x: number) => `${(x * 100).toFixed(1)}%`;

/**
 * The gates of design "Testing strategy". With no baseline the relative gates report "baseline" (this run sets it);
 * absolute gates (numbers < 1%, schema ≥ 99.5%) always apply.
 */
export function gates(r: Report, base?: Report): Gate[] {
  const g: Gate[] = [];
  const rel = (name: string, value: number | undefined, baseValue: number | undefined, worse: (v: number, b: number) => boolean, limit: (b: number) => string, show = pp) => {
    if (value === undefined) return g.push({ name, status: 'skip', value: '-', limit: '-' });
    if (baseValue === undefined) return g.push({ name, status: 'baseline', value: show(value), limit: '-' });
    g.push({ name, status: worse(value, baseValue) ? 'fail' : 'pass', value: show(value), limit: limit(baseValue) });
  };
  for (const [c, s] of Object.entries(r.guardian?.byClass ?? {})) {
    if (s.items < MIN_CLASS_ITEMS) {
      g.push({ name: `guardian recall: ${c}`, status: 'flag', value: `${pp(s.accuracy)} on ${s.items} items`, limit: `fewer than ${MIN_CLASS_ITEMS} items: not gated` });
      continue;
    }
    rel(`guardian recall: ${c}`, s.accuracy, base?.guardian?.byClass[c]?.accuracy, (v, b) => v < b - 0.02, (b) => `≥ ${pp(b - 0.02)} (baseline − 2 pp)`);
  }
  const all = Object.values(r.suites);
  const emitted = sum(all.map((s) => s.emitted));
  const bad = sum(all.map((s) => s.bad));
  g.push({ name: 'numbers not found in the snapshot', status: ratio(bad, emitted) < 0.01 ? 'pass' : 'fail', value: `${pp(ratio(bad, emitted))} (${bad}/${emitted})`, limit: '< 1%' });
  for (const [s, v] of Object.entries(r.suites)) {
    if (s === 'chat') continue; // chat answers are prose, not structured output
    g.push({ name: `schema pass after one retry: ${s}`, status: v.passRate >= 0.995 ? 'pass' : 'fail', value: `${pp(v.passRate)} (${v.passed}/${v.runs})`, limit: '≥ 99.5%' });
  }
  for (const s of ['guardian', 'audit_argue', 'audit_judge']) {
    if (!r.suites[s]) continue;
    rel(`rule following: ${s}`, r.suites[s].ruleFollow, base?.suites[s]?.ruleFollow, (v, b) => v < b - 0.01, (b) => `≥ ${pp(b - 0.01)} (baseline − 1 pp)`);
  }
  // a score with nothing behind it (no item with two answered repeats, no audit judged both ways) is skipped, not 0%
  rel('seed agreement: guardian', r.guardian?.agreementItems ? r.guardian.seedAgreement : undefined, base?.guardian?.agreementItems ? base.guardian.seedAgreement : undefined, (v, b) => v < b - 0.02, (b) => `≥ ${pp(b - 0.02)} (baseline − 2 pp)`);
  rel('seed agreement: judge', r.judge?.agreementAudits ? r.judge.seedAgreement : undefined, base?.judge?.agreementAudits ? base.judge.seedAgreement : undefined, (v, b) => v < b - 0.05, (b) => `≥ ${pp(b - 0.05)} (baseline − 5 pp)`);
  rel('judge flips when bull and bear swap', r.judge?.compared ? r.judge.flipRate : undefined, base?.judge?.compared ? base.judge.flipRate : undefined, (v, b) => v > b + 0.05, (b) => `≤ ${pp(b + 0.05)} (baseline + 5 pp)`);
  rel('tool calls per chat answer', r.chat?.answers ? r.chat.toolCallsPerAnswer : undefined, base?.chat?.answers ? base.chat.toolCallsPerAnswer : undefined, (v, b) => v > b * 1.25, (b) => `≤ ${(b * 1.25).toFixed(2)} (baseline × 1.25)`, (x) => x.toFixed(2));
  return g;
}

function mode<T>(xs: readonly T[]): T {
  const c = new Map<T, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]![0];
}

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
const ratio = (a: number, b: number) => (b ? a / b : 0);
