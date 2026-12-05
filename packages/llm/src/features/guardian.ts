import { createHash } from 'node:crypto';
import type { Decimal } from '@alpha/core';
import { RENDER_VERSION, refOf, resolveRef, type Snapshot } from '@alpha/snapshot';
import type { FeatureSpec } from '../llm.ts';
import { extractNumbers } from '../numbers.ts';
import { GuardianOutput, jsonSchemaOf } from '../schemas.ts';
import { guardianTemplate } from '../templates.ts';
import { allowedFor, parseJson } from '../validate.ts';

/**
 * Guardian annotations (design, "Event-gated guardian"; WP-24). The rule alert has already gone out; this adds one
 * verdict per setup that had a new event this tick, all setups in one call. Each setup is sent as its triage view
 * plus its new events. No tools; the input is assembled in code.
 */
export const GUARDIAN_PROMPT_VERSION = 'guardian@3';

export interface GuardianEventIn {
  /** the guardian_events row id */
  id: string;
  kind: string;
  /** the alert line (may hold HTML) */
  text: string;
  /** the structure event the rule read, and its price, when there is one */
  structureId?: string;
  price?: Decimal;
}

export interface GuardianSetup {
  tradeId: string;
  side: 'long' | 'short';
  snapshot: Snapshot;
  /** render(snapshot, 'triage').text */
  triage: string;
  events: GuardianEventIn[];
  /** the trade's invalidation level (full id), when its stop is a level: every verdict must cite it */
  invalidationLevelId?: string;
  /** the working stop price: a note must never quote it */
  stopPrice?: Decimal;
  /** the trade's first stop: 1 R is the entry's distance to it (the r line needs it) */
  initialStop?: Decimal;
}

export interface GuardianBatch { setups: GuardianSetup[] }

const SYSTEM = `You are the copilot of a crypto trading desk's setup guardian. Rule alerts on open trades have already been sent to the owner; you add one short note per SETUP that explains what the new events mean for that trade.

The verdict of each SETUP is already set by the desk's rules and printed on its line; you do not choose it:
- HOLD: the trade's own stop and exits manage it. On the desk's history, acting on guardian alerts other than an invalidation hit did not improve results, so a HOLD note never suggests acting.
- INVALIDATED: the trade's invalidation has printed (a break of structure against it on its timeframe); the owner should close it.

Rules:
- Use only the SNAPSHOT, the r line and the new events given. Prices in a snapshot are % from its px_ref; the r line is computed by code in R (1 R = the entry's distance to the first stop). Never recompute indicators or R.
- Explain, do not forecast: say what changed and where the trade stands in R. No predictions of price, no targets.
- For a HOLD verdict, never advise an action (no closing, exiting, trimming, taking profit, tightening or moving the stop).
- Cite levels and events by their refs exactly as printed (L..., E...). When a SETUP gives invalidation_ref, every note for it cites that ref. cites lists the refs your reason rests on; give [] when it rests on no level or event (a funding alert, say). A tradeId is never a cite.
- Never mention position size, quantity, leverage or margin, and never quote the stop price: cite the stop's ref or the r line instead.
- Quote only numbers printed in the input; prefer refs to prices.
- reason: one or two plain sentences, at most 300 characters.

Answer with JSON only: {"notes":[{"tradeId","cites","reason"}]}, exactly one entry per SETUP, in the order given.

Example. Input: SETUP tradeId=trd_A side=long verdict=HOLD invalidation_ref=L2, "r: open=+0.80 stop_room=0.60 locked=+0.20", a view with "levels: L2 sup -1.90% (1h)" and the event "Warning: 15m structure swept a low and closed back above [E9]".
Answer: {"notes":[{"tradeId":"trd_A","cites":["L2","E9"],"reason":"The 15m sweep at E9 closed back above; the trade is +0.80 R open with +0.20 R locked, and price is 1.90% above the invalidation L2."}]}`;

const stripHtml = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
/** Full ids in an alert line → the refs the view prints. */
const refsIn = (s: Snapshot, text: string) => text.replace(/\b[LE][0-9a-f]{7,}\b/g, (id) => refOf(s, id));

function eventLines(st: GuardianSetup): string[] {
  return st.events.map((e) => `- ${e.kind}: ${refsIn(st.snapshot, stripHtml(e.text))}`);
}

export type GuardianVerdict = 'HOLD' | 'INVALIDATED';

/**
 * The verdict is a rule, not a model call (WP-28 baseline): INVALIDATED when an invalidation hit is among the new
 * events, HOLD otherwise. On the replay set the LLM's four-way verdict scored at chance (24.9%) and was worth nothing
 * in R; closing on an invalidation hit was the only alert rule that did not lose R per trade.
 */
export function guardianVerdict(st: { events: ReadonlyArray<{ kind: string }> }): GuardianVerdict {
  return st.events.some((e) => e.kind === 'invalidation_hit') ? 'INVALIDATED' : 'HOLD';
}

export interface RFacts { open: number; stopRoom: number; locked: number }

/**
 * Where the trade stands in R, by code: R open at the mark, the working stop's distance below the mark (for a long)
 * in R, and the R the working stop locks in. On the replay set these were the facts most related to what holding on
 * gave; the model is shown them instead of working them out.
 */
export function rFacts(st: Pick<GuardianSetup, 'side' | 'snapshot' | 'stopPrice' | 'initialStop'>): RFacts | undefined {
  const entry = st.snapshot.position?.entry;
  if (!entry || !st.initialStop || !st.stopPrice) return undefined;
  const risk = entry.minus(st.initialStop).abs();
  if (!risk.gt(0)) return undefined;
  const d = st.side === 'long' ? 1 : -1;
  const r = (x: Decimal) => Math.round(x.mul(d).div(risk).toNumber() * 100) / 100;
  const mark = st.snapshot.pxRef;
  return { open: r(mark.minus(entry)), stopRoom: r(mark.minus(st.stopPrice)), locked: r(st.stopPrice.minus(entry)) };
}

const signed = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(2)}`;
function rLine(st: GuardianSetup): string {
  const f = rFacts(st);
  return f ? `r: open=${signed(f.open)} stop_room=${f.stopRoom.toFixed(2)} locked=${signed(f.locked)}` : 'r: unknown';
}

function setupBlock(st: GuardianSetup): string {
  const inv = st.invalidationLevelId ? ` invalidation_ref=${refOf(st.snapshot, st.invalidationLevelId)}` : '';
  return [`### SETUP tradeId=${st.tradeId} side=${st.side} verdict=${guardianVerdict(st)}${inv}`, rLine(st), st.triage, 'new events:', ...eventLines(st)].join('\n');
}

/**
 * The memo input: the same setups and events with the parts that change every tick taken out (as_of times, ages, bars
 * ago) and every % put in a 0.25% bin, so an unchanged picture hits the memo (design: "% moves to 0.25% bins").
 * Prices are already printed to the tick.
 */
export function guardianMemoInput(b: GuardianBatch): string {
  return b.setups
    .map((st) => setupBlock(st)
      .replace(/\s*\[as_of [^\]]*\]/g, '')
      .replace(/\b(as_of|age_s)=\S+/g, '$1=_')
      .replace(/\(\d+ bars? ago\)/g, '')
      // R facts in 0.25 R bins, like the % moves
      .replace(/^r: .*$/m, (line) => line.replace(/[+-]?\d+\.\d+/g, (v) => `${(Math.round(Number(v) * 4) / 4).toFixed(2)}`))
      .replace(/([+-]?\d+(?:\.\d+)?)%/g, (_m, v: string) => `${(Math.round(Number(v) * 4) / 4).toFixed(2)}%`))
    .join('\n\n');
}

const SIZE_WORDS = /\b(size|sizing|qty|quantity|contracts?|lots?|leverage|leveraged|notional|margin)\b/i;
/** advice a HOLD note must not give (a technical "close below L2" is not advice) */
const ADVICE = /\b(take (?:partial|some|profits?)|bank(?:ing)? (?:profits?|gains?|some)|tighten\w*|trim\w*|scale out|exit (?:now|the (?:trade|position))|close (?:it|now|the (?:trade|position)|out)|(?:move|raise|lower|trail) the stop|consider (?:closing|exiting|reducing))\b/i;

/** The refs a setup may cite: what its snapshot prints, plus the structure events its alerts name. */
function citable(st: GuardianSetup, ref: string): boolean {
  if (resolveRef(st.snapshot, ref)) return true;
  return st.events.some((e) => e.structureId && (e.structureId === ref || refOf(st.snapshot, e.structureId) === ref));
}

/**
 * Rule following (WP-24, guardian@3): one note per setup, known refs, the invalidation ref cited, no size, no stop
 * price, and no advice on a HOLD.
 */
export function guardianRules(b: GuardianBatch, out: GuardianOutput): string | null {
  const want = b.setups.map((s) => s.tradeId);
  const got = out.notes.map((v) => v.tradeId);
  if (got.length !== want.length || want.some((id) => got.filter((g) => g === id).length !== 1)) {
    return `give exactly one note per SETUP, for tradeIds ${want.join(', ')}`;
  }
  for (const v of out.notes) {
    const st = b.setups.find((s) => s.tradeId === v.tradeId)!;
    const unknown = v.cites.filter((c) => !citable(st, c));
    if (unknown.length) return `tradeId ${v.tradeId}: ${unknown.join(', ')} is not a ref printed for this SETUP`;
    if (st.invalidationLevelId) {
      const inv = refOf(st.snapshot, st.invalidationLevelId);
      if (!v.cites.includes(inv) && !v.cites.includes(st.invalidationLevelId)) return `tradeId ${v.tradeId}: cite the invalidation ref ${inv}`;
    }
    if (SIZE_WORDS.test(v.reason)) return `tradeId ${v.tradeId}: never mention position size, quantity, leverage or margin`;
    if (guardianVerdict(st) === 'HOLD' && ADVICE.test(v.reason)) return `tradeId ${v.tradeId}: the verdict is HOLD; explain what changed and never advise an action`;
    if (st.stopPrice) {
      const tick = st.snapshot.tickSize;
      if (extractNumbers(v.reason).some((n) => st.stopPrice!.sub(n.value).abs().lte(tick))) return `tradeId ${v.tradeId}: never quote the stop price; cite the stop's ref`;
    }
  }
  return null;
}

/** The free text of each note against what its setup showed: its r line, views, alert lines and cited prices. */
function numbersOf(b: GuardianBatch, out: GuardianOutput) {
  return out.notes.map((v) => {
    const st = b.setups.find((s) => s.tradeId === v.tradeId)!;
    const a = allowedFor(st.snapshot, [rLine(st), st.triage, eventLines(st).join('\n')], v.cites);
    for (const e of st.events) if (e.price && e.structureId && v.cites.some((c) => c === e.structureId || c === refOf(st.snapshot, e.structureId!))) a.prices.push({ value: e.price, tick: st.snapshot.tickSize });
    return { text: v.reason, allowed: a };
  });
}

export const guardianSpec: FeatureSpec<GuardianBatch, GuardianOutput> = {
  feature: 'guardian',
  promptVersion: GUARDIAN_PROMPT_VERSION,
  key: (b) => {
    const ids = b.setups.flatMap((s) => s.events.map((e) => e.id)).sort();
    const symbols = [...new Set(b.setups.map((s) => s.snapshot.instrument))].sort();
    return {
      ...(symbols.length === 1 ? { symbol: symbols[0]! } : {}),
      // the guardian_events rows of this tick: a re-run of the same tick replays instead of calling again
      eventId: `g:${createHash('sha256').update(ids.join(',')).digest('hex').slice(0, 16)}`,
      renderVersion: RENDER_VERSION,
      memoInput: guardianMemoInput(b),
    };
  },
  prompt: (b) => ({
    system: SYSTEM,
    messages: [{ role: 'user', content: b.setups.map(setupBlock).join('\n\n') }],
    output: { jsonSchema: jsonSchemaOf(GuardianOutput) },
  }),
  parse: (res, b) => parseJson(res, GuardianOutput, { rules: (v) => guardianRules(b, v), numbers: (v) => numbersOf(b, v) }),
  template: (_b, why) => guardianTemplate(why),
};

