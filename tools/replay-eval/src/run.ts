// replay-eval estimate | run (WP-28). Every suite goes through the production feature specs and the production LLM
// pipeline (createLlm: fallback, one retry, number check, template) on an in-memory trading DB, so what is scored is
// what the desk would send. Memo and idempotency replays are turned off: each repeat is a fresh call.
//
// A run never spends past --max-usd: before each call its worst case (prompt chars / 1.5 as input, the full output
// cap, three attempts) is reserved, and the run stops when the reservations would pass the cap.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseModelMap, splitModelRef, systemClock, type Config, type InstrumentId, type LlmFeature, type LlmModelMap, type LlmProvider, type Logger } from '@alpha/core';
import { ChatRepo, LlmRepo, MarketRepo, TradingRepo, openDb, openDbReadOnly } from '@alpha/db';
import {
  CHAT_MAX_STEPS, argueSpec, briefSpec, createLlm, extractNumbers, guardianSpec, judgeSpec, runChatTurn, worstCaseCost,
  type AuditArgument, type AuditIn, type BriefIn, type FeatureSpec, type GuardianSetup, guardianVerdict, type JudgeIn, type Llm, type LlmPrice, type LlmResult,
} from '@alpha/llm';
import { perpCoreUniverse } from '@alpha/marketdata';
import { LLM_PROVIDERS } from '../../../apps/server/src/llm.ts';
import { CHAT_FIXTURE_QUESTIONS, CHAT_FIXTURE_TOOLS } from './chat-fixture.ts';
import { auditInput, briefInput, guardianSetup } from './inputs.ts';
import { callOutcomes, chatScores, topErrors, gates, guardianScores, judgeScores, suiteScores, type Attempt, type CallRow, type ChatObs, type Final, type Gate, type GuardianObs, type JudgeObs, type Report, type VerdictValue, verdictValue } from './metrics.ts';
import { replayMarket, SET_VERSION, type ReplayItem } from './replay-set.ts';
import { batches, guardianSample, rng, shuffle } from './sample.ts';

export interface RunContext {
  cfg: Config;
  log: Logger;
  flag: (name: string) => string | undefined;
  has: (name: string) => boolean;
  setFile: string;
  replayDir: string;
  readSet: () => ReplayItem[];
}

const FEATURES = ['guardian', 'audit', 'brief', 'chat'] as const;
type Suite = (typeof FEATURES)[number];

/** what a run sends; built the same way by estimate and run, so the estimate prices the real prompts */
interface Plan {
  guardian: { batch: ReplayItem[]; input: { setups: GuardianSetup[] } }[];
  audits: AuditIn[];
  briefs: BriefIn[];
  chatQuestions: string[];
  repeats: number;
  skipped: Record<string, number>;
  /** the code verdict's R value over the whole set (free: no model call) */
  verdictValue?: VerdictValue;
}

function options(ctx: RunContext) {
  const num = (n: string, d: number) => (ctx.flag(n) !== undefined ? Number(ctx.flag(n)) : d);
  const features = (ctx.flag('features') ?? FEATURES.join(',')).split(',').map((s) => s.trim()) as Suite[];
  for (const f of features) if (!FEATURES.includes(f)) throw new Error(`--features: unknown suite ${f} (${FEATURES.join(', ')})`);
  return {
    features,
    repeats: num('repeats', 3),
    perClass: num('per-class', 400),
    limit: ctx.flag('limit') !== undefined ? num('limit', 0) : undefined,
    batch: num('batch', 4),
    audits: num('audits', 20),
    briefs: num('briefs', 5),
    chatQuestions: num('chat-questions', CHAT_FIXTURE_QUESTIONS.length),
    concurrency: num('concurrency', 4),
    seed: num('seed', 28),
    models: Object.fromEntries((ctx.flag('models') ?? '').split(',').filter(Boolean).map((kv) => kv.split('=') as [string, string])),
  };
}
type Options = ReturnType<typeof options>;

function buildPlan(ctx: RunContext, market: MarketRepo, o: Options): Plan {
  const av = ctx.cfg.ANALYSIS_VERSION;
  const skipped: Record<string, number> = {};
  const skip = (why: string) => { skipped[why] = (skipped[why] ?? 0) + 1; };
  const items = ctx.readSet();
  let sample = guardianSample(items, { perClass: o.perClass, seed: o.seed });
  if (o.limit !== undefined) sample = shuffle(sample, rng(o.seed)).slice(0, o.limit).sort((a, b) => a.t - b.t);

  const guardian: Plan['guardian'] = [];
  if (o.features.includes('guardian')) {
    const ok: { it: ReplayItem; setup: GuardianSetup }[] = [];
    for (const it of sample) {
      try {
        ok.push({ it, setup: guardianSetup(market, av, it) });
      } catch {
        skip('guardian: no snapshot at t');
      }
    }
    const setupOf = new Map(ok.map((x) => [x.it.id, x.setup]));
    for (const b of batches(ok.map((x) => x.it), o.batch)) guardian.push({ batch: b, input: { setups: b.map((it) => setupOf.get(it.id)!) } });
  }

  const audits: AuditIn[] = [];
  if (o.features.includes('audit')) {
    const seen = new Set<string>();
    for (const it of shuffle(sample, rng(o.seed + 1))) {
      if (audits.length >= o.audits) break;
      if (seen.has(it.instrument)) continue;
      seen.add(it.instrument);
      try {
        audits.push(auditInput(market, av, `aud_${audits.length}`, it.instrument as InstrumentId, it.t));
      } catch {
        skip('audit: no snapshot at t');
      }
    }
  }

  const briefs: BriefIn[] = [];
  if (o.features.includes('brief')) {
    // briefs over the watch list at 00:05 UTC on the last days with data (the universe is stored from R1 on)
    const venue = ctx.cfg.VENUES.find((v) => v.endsWith('usdm')) ?? ctx.cfg.VENUES[0]!;
    const last = market.candleRange(`${venue}:BTCUSDT` as InstrumentId, '1h')?.last ?? Date.now();
    for (let d = 1; briefs.length < o.briefs && d <= o.briefs * 3; d++) {
      const t = Math.floor(last / 86_400_000) * 86_400_000 - (d - 1) * 86_400_000 + 5 * 60_000;
      const watch = market.universeAt(perpCoreUniverse(venue), t) as InstrumentId[];
      if (!watch.length) { skip('brief: no universe at t'); continue; }
      const b = briefInput(market, av, `brf_${d}`, watch, t);
      if (b.rendered.text.split('\n').length < 4) { skip('brief: no instrument with data'); continue; }
      briefs.push(b);
    }
  }

  return {
    guardian, audits, briefs,
    chatQuestions: o.features.includes('chat') ? CHAT_FIXTURE_QUESTIONS.slice(0, o.chatQuestions) : [],
    repeats: o.repeats, skipped,
    ...(o.features.includes('guardian') ? { verdictValue: verdictValue(items, guardianVerdict) } : {}),
  };
}

/** the model map of a run: the configured one, with --models overrides, and budgets lifted (the run's cap is --max-usd) */
function evalMap(cfg: Config, o: Options, maxUsd: number): LlmModelMap {
  const json = JSON.parse(readFileSync(cfg.LLM_MODEL_MAP, 'utf8')) as { features: Record<string, { primary: string }>; budgets: Record<string, { dailyUsd: number; dailyCalls: number }> };
  for (const [f, ref] of Object.entries(o.models)) {
    if (!json.features[f]) throw new Error(`--models: unknown feature ${f}`);
    json.features[f].primary = ref;
  }
  const budgets = Object.values(json.budgets);
  for (const b of budgets) Object.assign(b, { dailyUsd: maxUsd, dailyCalls: 1_000_000 });
  return parseModelMap(json, maxUsd * budgets.length);
}

const SUITE_OF: Partial<Record<LlmFeature, string>> = { guardian: 'guardian', audit_argue: 'audit_argue', audit_judge: 'audit_judge', brief: 'brief', chat: 'chat' };
const SCHEMA_ERRORS = ['the answer is not valid JSON', 'the JSON does not match the schema'];

/** the free text of an answer, for the numbers count: JSON string fields that hold prose, or the whole text */
function proseOf(text: string): string[] {
  try {
    const out: string[] = [];
    JSON.parse(text, (k, v: unknown) => {
      if (typeof v === 'string' && ['reason', 'claim', 'condition', 'summary', 'text'].includes(k)) out.push(v);
      return v;
    });
    return out;
  } catch {
    return [text];
  }
}

/**
 * The run's LLM: the production pipeline, with every call (1) given a unique key and no memo, (2) refused once its
 * worst case would pass the cap, and (3) recorded: each parse attempt and each run's final source.
 */
function evalLlm(o: { cfg: Config; trading: TradingRepo; map: LlmModelMap; maxUsd: number; runId: string; log: Logger }) {
  const providers = new Map<string, LlmProvider>();
  for (const e of Object.values(o.map.features)) {
    for (const ref of [e.primary, e.fallback].filter((r): r is string => !!r)) {
      const name = splitModelRef(ref).provider;
      const p = LLM_PROVIDERS[name]?.(o.cfg);
      if (p) providers.set(name, p);
    }
  }
  if (!providers.size) throw new Error('no LLM provider configured: set GEMINI_BACKEND and its key');
  const llm = createLlm({
    map: o.map, providers, repo: new LlmRepo(o.trading.db), clock: systemClock, log: o.log,
    price: (p, m, t) => o.trading.llmPrice(p, m, t), globalDailyCapUsd: o.maxUsd * Object.keys(o.map.budgets).length, timeoutMs: o.cfg.LLM_TIMEOUT_MS,
  });
  const attempts: Attempt[] = [];
  const finals: Final[] = [];
  const spent = () => (o.trading.db.prepare('SELECT COALESCE(SUM(cost_usd), 0) s FROM llm_calls').get() as { s: number }).s;
  let reserved = 0;
  let stopped: string | null = null;
  let n = 0;
  const priceOf = (f: LlmFeature): LlmPrice => {
    const { provider, model } = splitModelRef(o.map.features[f]!.primary);
    const p = o.trading.llmPrice(provider, model, systemClock.now());
    if (!p) throw new Error(`no llm_prices row for ${o.map.features[f]!.primary}`);
    return p;
  };
  const worstOf = <I, O>(spec: FeatureSpec<I, O>, input: I) => {
    const pr = spec.prompt(input);
    const chars = pr.system.length + pr.messages.reduce((a, m) => a + m.content.length, 0);
    return worstCaseCost(chars, o.map.features[spec.feature]!.maxOutputTokens, priceOf(spec.feature)).toNumber() * 3;
  };

  const run = async <I, O>(spec: FeatureSpec<I, O>, input: I): Promise<LlmResult<O>> => {
    const suite = SUITE_OF[spec.feature] ?? spec.feature;
    const worst = worstOf(spec, input);
    if (stopped || spent() + reserved + worst > o.maxUsd) {
      stopped ??= `stopped before the cap: $${spent().toFixed(4)} spent + $${(reserved + worst).toFixed(4)} reserved > $${o.maxUsd}`;
      return { value: spec.template(input, 'cap'), source: 'template', reason: 'cap', callIds: [], costUsd: 0 };
    }
    reserved += worst;
    const k = ++n;
    const wrapped: FeatureSpec<I, O> = {
      ...spec,
      key: (x) => {
        const { memoInput: _memo, ...key } = spec.key(x);
        return { ...key, eventId: `${o.runId}:${k}:${key.eventId}` };
      },
      parse: (res, x) => {
        const p = spec.parse(res, x);
        const texts = proseOf(res.text);
        const emitted = texts.reduce((a, t) => a + extractNumbers(t).length, 0);
        const listed = !p.ok && p.outcome === 'number_mismatch' ? (/not in the snapshot: (.*?)\. Use only/.exec(p.error)?.[1] ?? '').split(', ').filter(Boolean).length : 0;
        attempts.push({
          suite, emitted, bad: listed, ...(p.ok ? {} : { error: p.error, answer: res.text.slice(0, 2000) }),
          outcome: p.ok ? 'ok' : p.outcome === 'number_mismatch' ? 'numbers' : SCHEMA_ERRORS.some((s) => p.error.startsWith(s)) ? 'schema' : 'rule',
        });
        return p;
      },
    };
    try {
      const r = await llm.run(wrapped, input);
      finals.push({ suite, source: r.source === 'template' ? 'template' : 'llm', ...(r.reason ? { reason: r.reason } : {}) });
      return r;
    } finally {
      reserved -= worst;
    }
  };
  const evalLlmView: Llm = { ...llm, run };
  return { llm: evalLlmView, attempts, finals, spent, stopped: () => stopped, worstOf };
}

/** the judge with BEAR shown before BULL: the same prompt, the two argument lines swapped */
const judgeSwapped: FeatureSpec<JudgeIn, ReturnType<typeof judgeSpec.template>> = {
  ...judgeSpec,
  prompt: (j) => {
    const p = judgeSpec.prompt(j);
    return {
      ...p,
      messages: p.messages.map((m) => {
        const lines = m.content.split('\n');
        const a = lines.findIndex((l) => l.startsWith('BULL: '));
        const b = lines.findIndex((l) => l.startsWith('BEAR: '));
        if (a < 0 || b < 0) return m;
        [lines[a], lines[b]] = [lines[b]!, lines[a]!];
        return { ...m, content: lines.join('\n') };
      }),
    };
  },
};

async function pool<T>(xs: readonly T[], n: number, f: (x: T) => Promise<void>): Promise<void> {
  let k = 0;
  await Promise.all(Array.from({ length: Math.max(1, n) }, async () => {
    while (k < xs.length) await f(xs[k++]!);
  }));
}

/** expected output tokens per call (answer + thinking) for the estimate; the hard stop uses the full output cap */
const EXPECTED_OUT: Record<string, (units: number) => number> = {
  guardian: (setups) => 40 + 110 * setups, audit_argue: () => 450, audit_judge: () => 1_800, brief: () => 900, chat: () => 500,
};
/** a chat question: about two steps, each about 4k input tokens (the S13 run: 7 turns + compaction for $0.0091) */
const CHAT_STEPS = 2;
const CHAT_STEP_TOKENS = 4_000;

function estimate(plan: Plan, map: LlmModelMap, trading: TradingRepo): { rows: Record<string, unknown>[]; expected: number; worst: number } {
  const now = systemClock.now();
  const price = (f: LlmFeature) => {
    const { provider, model } = splitModelRef(map.features[f]!.primary);
    return { ref: map.features[f]!.primary, p: trading.llmPrice(provider, model, now)! };
  };
  const rows: Record<string, unknown>[] = [];
  const add = (f: LlmFeature, calls: number, chars: number, outTokens: number, worstChars: number) => {
    const { ref, p } = price(f);
    const inTok = chars / 1.9;
    const expected = (inTok * p.input + outTokens * p.output) / 1e6;
    const worst = worstCaseCost(worstChars, map.features[f]!.maxOutputTokens, p).toNumber() * calls * 3;
    rows.push({ feature: f, model: ref, calls, inputTokens: Math.round(inTok), outputTokens: Math.round(outTokens), expectedUsd: round4(expected), worstUsd: round4(worst) });
  };
  const chars = <I, O>(spec: FeatureSpec<I, O>, input: I) => {
    const pr = spec.prompt(input);
    return pr.system.length + pr.messages.reduce((a, m) => a + m.content.length, 0);
  };
  const R = plan.repeats;
  if (plan.guardian.length) {
    const c = plan.guardian.map((g) => chars(guardianSpec, g.input));
    add('guardian', plan.guardian.length * R, sum(c) * R, sum(plan.guardian.map((g) => EXPECTED_OUT.guardian!(g.batch.length))) * R, Math.max(...c));
  }
  if (plan.audits.length) {
    const c = plan.audits.map((a) => chars(argueSpec('bull'), a));
    add('audit_argue', plan.audits.length * 2, sum(c) * 2, plan.audits.length * 2 * EXPECTED_OUT.audit_argue!(1), Math.max(...c));
    // the judge sees the view and both arguments (about 1,500 characters of JSON)
    add('audit_judge', plan.audits.length * 2 * R, (sum(c) + plan.audits.length * 1_500) * 2 * R, plan.audits.length * 2 * R * EXPECTED_OUT.audit_judge!(1), Math.max(...c) + 1_500);
  }
  if (plan.briefs.length) {
    const c = plan.briefs.map((b) => chars(briefSpec, b));
    add('brief', plan.briefs.length * R, sum(c) * R, plan.briefs.length * R * EXPECTED_OUT.brief!(1), Math.max(...c));
  }
  if (plan.chatQuestions.length) {
    const steps = plan.chatQuestions.length * R * CHAT_STEPS;
    add('chat', plan.chatQuestions.length * R * CHAT_MAX_STEPS, steps * CHAT_STEP_TOKENS * 1.9, steps * EXPECTED_OUT.chat!(1), 30_000);
  }
  return { rows, expected: sum(rows.map((r) => r.expectedUsd as number)), worst: sum(rows.map((r) => r.worstUsd as number)) };
}

export async function runCommand(cmd: string | undefined, ctx: RunContext): Promise<void> {
  if (cmd !== 'estimate' && cmd !== 'run') {
    console.log('usage: replay-eval build [--limit-trades N] | estimate [opts] | run --max-usd X [opts] [--baseline]\n'
      + '  opts: --features guardian,audit,brief,chat --repeats 3 --per-class 400 --limit N --batch 4 --audits 20 --briefs 5\n'
      + '        --chat-questions 7 --concurrency 4 --seed 28 --models feature=provider:model,...');
    process.exitCode = 1;
    return;
  }
  if (!existsSync(ctx.setFile)) throw new Error(`no replay set at ${ctx.setFile}: run "replay-eval build" first`);
  const o = options(ctx);
  const market = replayMarket(new MarketRepo(openDbReadOnly(join(ctx.cfg.DATA_DIR, 'market.db'), 'market')));
  const trading = new TradingRepo(openDb(':memory:', 'trading'));
  trading.seedDefaults(systemClock.now());
  const maxUsd = Number(ctx.flag('max-usd') ?? 0);
  if (cmd === 'run' && !(maxUsd > 0)) throw new Error('run needs --max-usd X: the run stops before X is spent');
  const map = evalMap(ctx.cfg, o, maxUsd > 0 ? maxUsd : 1);

  const t0 = Date.now();
  const plan = buildPlan(ctx, market, o);
  const est = estimate(plan, map, trading);
  console.log(JSON.stringify({ guardianItems: sum(plan.guardian.map((g) => g.batch.length)), guardianCalls: plan.guardian.length, audits: plan.audits.length, briefs: plan.briefs.length, chatQuestions: plan.chatQuestions.length, repeats: plan.repeats, skipped: plan.skipped, builtInS: Math.round((Date.now() - t0) / 1000) }));
  console.table(est.rows);
  if (plan.verdictValue) console.log('guardian verdict value over the set (code, no model call):', JSON.stringify(plan.verdictValue));
  console.log(`expected about $${est.expected.toFixed(2)}; worst case $${est.worst.toFixed(2)} (every call at its output cap, three attempts)`);
  if (cmd === 'estimate') return;

  const runId = `run_${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}`;
  const dir = join(ctx.replayDir, runId);
  mkdirSync(dir, { recursive: true });
  const outFile = join(dir, 'outputs.jsonl');
  const out = (row: Record<string, unknown>) => appendFileSync(outFile, `${JSON.stringify(row)}\n`);
  const e = evalLlm({ cfg: ctx.cfg, trading, map, maxUsd, runId, log: ctx.log });
  const gObs: GuardianObs[] = [];
  const jObs: JudgeObs[] = [];
  const cObs: ChatObs[] = [];
  const progress = (what: string, k: number, n: number) => { if (k % 50 === 0 || k === n) ctx.log.info({ what, done: k, of: n, spentUsd: round4(e.spent()) }, 'replay-eval: progress'); };

  // guardian: every batch, every repeat
  const jobs = plan.guardian.flatMap((g) => Array.from({ length: plan.repeats }, (_, rep) => ({ g, rep })));
  let done = 0;
  await pool(jobs, o.concurrency, async ({ g, rep }) => {
    const r = await e.llm.run(guardianSpec, g.input);
    if (r.reason === 'cap' && e.stopped()) return;
    for (const it of g.batch) {
      const v = r.source === 'template' ? undefined : r.value.notes.find((x) => x.tradeId === it.tradeId);
      const verdict = guardianVerdict(it);
      gObs.push({ itemId: it.id, rep, verdict, note: v ? { cites: v.cites.length } : null });
      out({ suite: 'guardian', rep, itemId: it.id, label: it.label, source: r.source, verdict, cites: v?.cites ?? null, reason: v?.reason ?? r.reason ?? null });
    }
    progress('guardian', ++done, jobs.length);
  });

  // audits: one bull and one bear per snapshot, then the judge in both orders, each repeated
  await pool(plan.audits, o.concurrency, async (a) => {
    const [bull, bear] = [await e.llm.run(argueSpec('bull'), a), await e.llm.run(argueSpec('bear'), a)];
    out({ suite: 'audit_argue', auditId: a.id, symbol: a.symbol, bull: bull.value, bear: bear.value, sources: [bull.source, bear.source] });
    if (bull.source === 'template' || bear.source === 'template') return;
    const j: JudgeIn = { ...a, bull: bull.value as AuditArgument, bear: bear.value as AuditArgument };
    for (let rep = 0; rep < plan.repeats; rep++) {
      for (const [order, spec] of [['bull_first', judgeSpec], ['bear_first', judgeSwapped]] as const) {
        const r = await e.llm.run(spec, j);
        if (r.reason === 'cap' && e.stopped()) return;
        const ok = r.source !== 'template';
        jObs.push({ auditId: a.id, order, rep, stronger: ok ? r.value.stronger : null, lean: ok ? r.value.lean : null });
        out({ suite: 'audit_judge', auditId: a.id, order, rep, source: r.source, value: r.value });
      }
    }
  });

  // briefs: each repeated
  await pool(plan.briefs.flatMap((b) => Array.from({ length: plan.repeats }, (_, rep) => ({ b, rep }))), o.concurrency, async ({ b, rep }) => {
    const r = await e.llm.run(briefSpec, b);
    out({ suite: 'brief', briefId: b.id, rep, source: r.source, text: r.value });
  });

  // chat: the fixture questions in one conversation per repeat (turns depend on the earlier ones, so in order)
  await pool(Array.from({ length: plan.chatQuestions.length ? plan.repeats : 0 }, (_, rep) => rep), o.concurrency, async (rep) => {
    const repo = new ChatRepo(trading.db);
    for (const [q, text] of plan.chatQuestions.entries()) {
      let toolCalls = 0;
      const r = await runChatTurn({
        llm: e.llm, repo, tools: CHAT_FIXTURE_TOOLS, conversationId: `${runId}:chat:${rep}`, symbol: 'v1:XYZUSDT', text, now: systemClock.now(),
        onEvent: (ev) => { if (ev.type === 'tool') toolCalls++; },
      });
      if (e.stopped()) return;
      cObs.push({ rep, question: q, toolCalls, source: r.source });
      out({ suite: 'chat', rep, question: q, source: r.source, toolCalls, text: r.text });
    }
  });

  const calls = trading.db.prepare('SELECT feature, provider, model, outcome, input_tokens, cached_input_tokens, output_tokens, reasoning_tokens, cost_usd, latency_ms FROM llm_calls ORDER BY rowid').all() as unknown as CallRow[];
  writeFileSync(join(dir, 'failures.jsonl'), e.attempts.filter((a) => a.error).map((a) => JSON.stringify(a)).join('\n') + '\n');
  writeFileSync(join(dir, 'calls.jsonl'), calls.map((c) => JSON.stringify(c)).join('\n') + '\n');
  const report: Report = {
    runId, setVersion: SET_VERSION, repeats: plan.repeats, spentUsd: round4(e.spent()), stopped: e.stopped(),
    models: Object.fromEntries(Object.entries(map.features).map(([f, v]) => [f, v.primary])),
    suites: suiteScores(e.attempts, e.finals),
    errors: topErrors(e.attempts),
    calls: callOutcomes(calls, (f) => map.features[f as LlmFeature]?.maxOutputTokens ?? Infinity),
    ...(gObs.length ? { guardian: guardianScores(gObs) } : {}),
    ...(plan.verdictValue ? { verdictValue: plan.verdictValue } : {}),
    ...(jObs.length ? { judge: judgeScores(jObs) } : {}),
    ...(cObs.length ? { chat: chatScores(cObs) } : {}),
  };
  const baseFile = join(ctx.replayDir, 'baseline.json');
  const base = !ctx.has('baseline') && existsSync(baseFile) ? (JSON.parse(readFileSync(baseFile, 'utf8')) as Report) : undefined;
  const g = gates(report, base);
  writeFileSync(join(dir, 'report.json'), `${JSON.stringify({ ...report, options: o, plan: { skipped: plan.skipped, estimate: est }, baseline: base?.runId ?? null, gates: g }, null, 2)}\n`);
  writeFileSync(join(dir, 'report.md'), reportMd(report, g, base, plan));
  if (ctx.has('baseline')) {
    if (report.stopped) console.log('not stored as the baseline: the run stopped before it finished');
    else writeFileSync(baseFile, `${JSON.stringify(report, null, 2)}\n`);
  }
  console.log(`\n${dir}\nspent $${report.spentUsd}${report.stopped ? ` (${report.stopped})` : ''}`);
  console.table(g);
}

function reportMd(r: Report, g: Gate[], base: Report | undefined, plan: Plan): string {
  const pct = (x: number | null | undefined) => (x === null || x === undefined ? '-' : `${(x * 100).toFixed(1)}%`);
  const lines = [
    `# Replay eval ${r.runId}`, '',
    `- Set: \`${r.setVersion}\`; ${r.repeats} repeats; spent $${r.spentUsd}${r.stopped ? `; **${r.stopped}**` : ''}.`,
    `- Baseline: ${base ? `\`${base.runId}\`` : 'none (this run is compared to nothing; relative gates show "baseline")'}.`,
    `- Models: ${Object.entries(r.models).map(([f, m]) => `${f} \`${m}\``).join(', ')}.`,
    `- Skipped while building inputs: ${Object.entries(plan.skipped).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}.`,
    '', '## Gates', '', '| Gate | Status | Value | Limit |', '|---|---|---|---|',
    ...g.map((x) => `| ${x.name} | ${x.status} | ${x.value} | ${x.limit} |`),
  ];
  if (r.verdictValue) {
    const v = r.verdictValue;
    const f = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(3)}`;
    lines.push('', '## Guardian verdict value', '',
      'The verdict is code: INVALIDATED when an invalidation hit is among the events, HOLD otherwise. Following it closes a trade at the mark of its first INVALIDATED event; holding keeps the actual exit. Scored over every trade in the set.', '',
      `- ${v.trades} trades; the verdict closes ${v.closes} early.`,
      `- Following the verdict: ${f(v.followR)} R per trade; holding: ${f(v.holdR)} R per trade.`,
      `- Difference: ${f(v.deltaR)} R per trade (se ${v.deltaSe.toFixed(3)}).`);
  }
  if (r.guardian) lines.push('', '## Guardian notes', '', `- ${r.guardian.notes} notes for ${r.guardian.obs} (item, repeat) pairs (HOLD ${r.guardian.verdicts.HOLD}, INVALIDATED ${r.guardian.verdicts.INVALIDATED}); the rest fell back to the template.`, `- ${pct(r.guardian.citeShare)} of notes cite at least one ref.`);
  if (r.judge) lines.push('', '## Judge', '', `- ${r.judge.flips} flips in ${r.judge.compared} audits (${pct(r.judge.flipRate)}) when BEAR is shown before BULL.`, `- Seed agreement ${pct(r.judge.seedAgreement)} over ${r.judge.agreementAudits} audits.`);
  if (r.chat) lines.push('', '## Chat', '', `- ${r.chat.answers} answers, ${r.chat.toolCalls} tool calls: ${r.chat.toolCallsPerAnswer.toFixed(2)} per answer.`);
  lines.push('', '## Per suite', '', '| Suite | Runs | Passed | Attempts | Schema fails | Rule fails | Number fails | Numbers emitted | Not found |', '|---|---|---|---|---|---|---|---|---|',
    ...Object.entries(r.suites).map(([s, v]) => `| ${s} | ${v.runs} | ${v.passed} | ${v.attempts} | ${v.schemaFail} | ${v.ruleFail} | ${v.numberFail} | ${v.emitted} | ${v.bad} |`),
    '', 'Attempts count parsed answers; an answer cut off at the output cap is never parsed and is not retried (see the calls table).',
    '', '## Provider calls by outcome', '', '| Feature | Outcomes |', '|---|---|',
    ...Object.entries(r.calls).map(([f, o]) => `| ${f} | ${Object.entries(o).map(([k, n]) => `${k} ${n}`).join(', ')} |`), '',
    '## Most common failures', '', '| Suite | Count | Message (ids and numbers folded) |', '|---|---|---|',
    ...Object.entries(r.errors ?? {}).flatMap(([s, es]) => es.map((x) => `| ${s} | ${x.count} | ${x.error.replace(/\|/g, '/')} |`)), '');
  return lines.join('\n');
}

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
const round4 = (x: number) => Math.round(x * 10_000) / 10_000;
