import { refOf, resolveRef, RENDER_VERSION, type Snapshot } from '@alpha/snapshot';
import type { Logger, OutboundMessage } from '@alpha/core';
import type { AuditRepo, AuditRow } from '@alpha/db';
import type { FeatureSpec, Llm, Parsed } from '../llm.ts';
import { AuditArgument, AuditJudge, jsonSchemaOf } from '../schemas.ts';
import { auditTemplate } from '../templates.ts';
import { allowedFor, parseJson } from '../validate.ts';

/**
 * Audits (design, "/audit"; WP-26): a bull and a bear argue from the same snapshot in two separate calls with no shared
 * history, then a judge on a different model reads both. Every argument cites level and event refs; code renders the
 * prices. Bull and bear share the [system + snapshot] prefix and differ only in the last role line, so a prefix cache
 * can hit.
 */
export const AUDIT_PROMPT_VERSION = 'audit@1';
export const AUDIT_CALLS = 3;

export interface AuditIn {
  id: string;
  symbol: string;
  snapshot: Snapshot;
  /** render(snapshot, 'plan').text */
  view: string;
}
export interface JudgeIn extends AuditIn {
  bull: AuditArgument;
  bear: AuditArgument;
}

const SYSTEM_ARGUE = `You argue one side of an audit on a crypto trading desk. The input is a SNAPSHOT of one instrument computed by the desk's engine. All prices in it are % from px_ref; never recompute indicators.

Make the strongest honest case for your side from the SNAPSHOT only:
- 1 to 5 points, each a short claim that cites the level and event refs it rests on (L..., E..., exactly as printed);
- the invalidation: the one ref whose break would prove your side wrong, and the condition in a few words.

Rules: quote only numbers printed in the SNAPSHOT; prefer refs to prices; no position sizes and no orders.
Answer with JSON only: {"stance","points":[{"claim","cites"}],"invalidation":{"ref","condition"}}.`;

const SYSTEM_JUDGE = `You judge an audit on a crypto trading desk. The input is a SNAPSHOT of one instrument and two arguments about it, BULL and BEAR, that cite level and event refs. All prices are % from px_ref.

Decide from the SNAPSHOT which argument is better supported, and what that means for the instrument now:
- lean: long, short or stand_aside (stand_aside when neither side is clearly stronger or the data is stale);
- confidence: low, medium or high;
- stronger: bull, bear or neither;
- summary: two or three plain sentences naming the deciding refs;
- cites: the refs the decision rests on.

Rules: check each claim against the SNAPSHOT and ignore claims it does not support; quote only numbers printed in the SNAPSHOT; no position sizes and no orders.
Answer with JSON only: {"lean","confidence","stronger","summary","cites"}.`;

const ROLE = { bull: 'ROLE: BULL. Argue that the instrument is more likely to go up from here.', bear: 'ROLE: BEAR. Argue that the instrument is more likely to go down from here.' };

const citable = (s: Snapshot, ref: string) => resolveRef(s, ref) !== undefined;

function argueRules(stance: 'bull' | 'bear', a: AuditIn, v: AuditArgument): string | null {
  if (v.stance !== stance) return `stance must be "${stance}"`;
  const refs = [...v.points.flatMap((p) => p.cites), v.invalidation.ref];
  const unknown = refs.filter((r) => !citable(a.snapshot, r));
  return unknown.length ? `${[...new Set(unknown)].join(', ')} is not a ref printed in the SNAPSHOT` : null;
}

export function argueSpec(stance: 'bull' | 'bear'): FeatureSpec<AuditIn, AuditArgument> {
  return {
    feature: 'audit_argue',
    promptVersion: AUDIT_PROMPT_VERSION,
    key: (a) => ({ symbol: a.symbol, eventId: `${a.id}:${stance}`, renderVersion: RENDER_VERSION }),
    prompt: (a) => ({
      system: SYSTEM_ARGUE,
      messages: [{ role: 'user', content: `${a.view}\n\n${ROLE[stance]}` }],
      output: { jsonSchema: jsonSchemaOf(AuditArgument) },
    }),
    parse: (res, a) => parseJson(res, AuditArgument, {
      rules: (v) => argueRules(stance, a, v),
      numbers: (v) => [
        ...v.points.map((p) => ({ text: p.claim, allowed: allowedFor(a.snapshot, [a.view], p.cites) })),
        { text: v.invalidation.condition, allowed: allowedFor(a.snapshot, [a.view], [v.invalidation.ref]) },
      ],
    }),
    // never used: runAudit turns any template into the audit's own template
    template: () => ({ stance, points: [{ claim: '-', cites: [] }], invalidation: { ref: 'L0', condition: '-' } }),
  };
}

export const judgeSpec: FeatureSpec<JudgeIn, AuditJudge> = {
  feature: 'audit_judge',
  promptVersion: AUDIT_PROMPT_VERSION,
  key: (j) => ({ symbol: j.symbol, eventId: `${j.id}:judge`, renderVersion: RENDER_VERSION }),
  prompt: (j) => ({
    system: SYSTEM_JUDGE,
    messages: [{ role: 'user', content: `${j.view}\n\nBULL: ${JSON.stringify(j.bull)}\nBEAR: ${JSON.stringify(j.bear)}` }],
    output: { jsonSchema: jsonSchemaOf(AuditJudge) },
  }),
  parse: (res, j): Parsed<AuditJudge> => parseJson(res, AuditJudge, {
    rules: (v) => {
      const unknown = v.cites.filter((r) => !citable(j.snapshot, r));
      return unknown.length ? `${unknown.join(', ')} is not a ref printed in the SNAPSHOT` : null;
    },
    numbers: (v) => [{ text: v.summary, allowed: allowedFor(j.snapshot, [j.view], v.cites) }],
  }),
  template: () => ({ lean: 'stand_aside', confidence: 'low', stronger: 'neither', summary: '-', cites: [] }),
};

/** Refs → full ids, for storage (audits keep full ids; the render's refs change when the snapshot does). */
function toIds<T>(s: Snapshot, v: T): T {
  return JSON.parse(JSON.stringify(v), (k, x) => {
    if ((k === 'ref' || /^\d+$/.test(k)) && typeof x === 'string' && /^[LE][0-9a-f]{1,16}$/.test(x)) return resolveRef(s, x) ?? x;
    return x;
  }) as T;
}

export interface AuditResult { row: AuditRow; html: string }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A cited ref with its price, rendered by code from the snapshot. */
function cite(s: Snapshot, ref: string): string {
  const id = resolveRef(s, ref);
  const p = id && (s.levels.items.find((l) => l.id === id)?.price ?? s.structure.recent.find((e) => e.id === id)?.price);
  return p ? `${refOf(s, id!)} ${p.toFixed()}` : ref;
}

export function auditHtml(symbol: string, s: Snapshot, bull: AuditArgument, bear: AuditArgument, judge: AuditJudge): string {
  const side = (name: string, a: AuditArgument) => [
    `<b>${name}</b>`,
    ...a.points.map((p) => `• ${esc(p.claim)}${p.cites.length ? ` <code>${esc(p.cites.map((c) => cite(s, c)).join(' · '))}</code>` : ''}`),
    `  wrong if: ${esc(a.invalidation.condition)} <code>${esc(cite(s, a.invalidation.ref))}</code>`,
  ];
  return [
    `<b>Audit · ${esc(symbol)}</b>: ${judge.lean.replace('_', ' ')} (${judge.confidence}), stronger: ${judge.stronger}`,
    esc(judge.summary) + (judge.cites.length ? ` <code>${esc(judge.cites.map((c) => cite(s, c)).join(' · '))}</code>` : ''),
    '',
    ...side('Bull', bull),
    ...side('Bear', bear),
  ].join('\n');
}

/**
 * Run one audit: queued when the audit budget has no room for all three calls (it reruns the next UTC day), else bull
 * and bear in parallel, then the judge. Any failed call fails the audit with its template text. The row is stored in
 * every case.
 */
export async function runAudit(o: { llm: Llm; repo: AuditRepo; input: AuditIn; hash: string; now: number; notify?: (m: OutboundMessage) => Promise<unknown>; log?: Logger }): Promise<AuditResult> {
  const { llm, input: a, now } = o;
  const base = { id: a.id, symbol: a.symbol, t: now, snapshotHash: o.hash, renderVersion: RENDER_VERSION, createdAt: now };
  const send = async (html: string) => { await o.notify?.({ html, severity: 'info', key: `audit:${a.id}`, audience: 'owner' }); };
  const finish = async (row: AuditRow, html: string) => {
    o.repo.upsert(row);
    o.log?.info({ audit: a.id, symbol: a.symbol, status: row.status }, 'audit');
    await send(html);
    return { row, html };
  };

  if (!llm.enabled('audit_argue') || !llm.enabled('audit_judge')) {
    const t = auditTemplate('disabled');
    return finish({ ...base, status: 'failed', bull: null, bear: null, judge: null, bullCallId: null, bearCallId: null, judgeCallId: null }, esc(t.text));
  }
  if (llm.headroom('audit_argue').calls < AUDIT_CALLS || llm.headroom('audit_judge').calls < AUDIT_CALLS) {
    const t = auditTemplate('cap');
    return finish({ ...base, status: 'queued', bull: null, bear: null, judge: null, bullCallId: null, bearCallId: null, judgeCallId: null }, `<b>Audit · ${esc(a.symbol)}</b>: ${esc(t.text)}`);
  }

  const [bull, bear] = await Promise.all([llm.run(argueSpec('bull'), a), llm.run(argueSpec('bear'), a)]);
  const failed = (why: Exclude<typeof bull.reason, undefined>) => auditTemplate(why);
  if (bull.source === 'template' || bear.source === 'template') {
    const t = failed((bull.reason ?? bear.reason)!);
    return finish({ ...base, status: t.status, bull: null, bear: null, judge: null, bullCallId: bull.callIds.at(-1) ?? null, bearCallId: bear.callIds.at(-1) ?? null, judgeCallId: null }, `<b>Audit · ${esc(a.symbol)}</b>: ${esc(t.text)}`);
  }
  const judge = await llm.run(judgeSpec, { ...a, bull: bull.value, bear: bear.value });
  if (judge.source === 'template') {
    const t = failed(judge.reason!);
    return finish({ ...base, status: t.status, bull: toIds(a.snapshot, bull.value), bear: toIds(a.snapshot, bear.value), judge: null, bullCallId: bull.callIds.at(-1)!, bearCallId: bear.callIds.at(-1)!, judgeCallId: judge.callIds.at(-1) ?? null }, `<b>Audit · ${esc(a.symbol)}</b>: ${esc(t.text)}`);
  }
  return finish(
    {
      ...base, status: 'ok',
      bull: toIds(a.snapshot, bull.value), bear: toIds(a.snapshot, bear.value), judge: toIds(a.snapshot, judge.value),
      bullCallId: bull.callIds.at(-1)!, bearCallId: bear.callIds.at(-1)!, judgeCallId: judge.callIds.at(-1)!,
    },
    auditHtml(a.symbol, a.snapshot, bull.value, bear.value, judge.value),
  );
}
