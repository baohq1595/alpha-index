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
export const GUARDIAN_PROMPT_VERSION = 'guardian@2';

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
  /** the working stop price: a verdict must never quote it */
  stopPrice?: Decimal;
}

export interface GuardianBatch { setups: GuardianSetup[] }

const SYSTEM = `You are the copilot of a crypto trading desk's setup guardian. Rule alerts on open trades have already been sent to the owner; you add one short annotation per SETUP.

Verdicts:
- HOLD: the trade's thesis still stands; no action.
- TIGHTEN: still valid, but risk has risen; the owner may move the stop closer.
- TAKE_PARTIAL: a target or a strong opposing level is reached; the owner may bank part of the trade.
- INVALIDATED: the trade's invalidation has happened; the owner should close it.

Rules:
- Use only the SNAPSHOT and the new events given. Prices in a snapshot are % from its px_ref. Never recompute indicators.
- Cite levels and events by their refs exactly as printed (L..., E...). When a SETUP gives invalidation_ref, every verdict for it cites that ref. cites lists the refs your reason rests on; give [] when it rests on no level or event (a funding alert, say). A tradeId is never a cite.
- Never mention position size, quantity, leverage or margin, and never quote the stop price: cite the stop's ref instead.
- Quote only numbers printed in the input; prefer refs to prices.
- reason: one or two plain sentences, at most 300 characters.

Answer with JSON only: {"verdicts":[{"tradeId","verdict","cites","reason"}]}, exactly one entry per SETUP, in the order given.

Example. Input: SETUP tradeId=trd_A side=long invalidation_ref=L2, a view with "levels: L2 sup -1.90% (1h)" and the event "Warning: 15m structure swept a low and closed back above [E9]".
Answer: {"verdicts":[{"tradeId":"trd_A","verdict":"HOLD","cites":["L2","E9"],"reason":"The 15m sweep at E9 closed back above, and price is still 1.90% above the invalidation L2."}]}`;

const stripHtml = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
/** Full ids in an alert line → the refs the view prints. */
const refsIn = (s: Snapshot, text: string) => text.replace(/\b[LE][0-9a-f]{7,}\b/g, (id) => refOf(s, id));

function eventLines(st: GuardianSetup): string[] {
  return st.events.map((e) => `- ${e.kind}: ${refsIn(st.snapshot, stripHtml(e.text))}`);
}

function setupBlock(st: GuardianSetup): string {
  const inv = st.invalidationLevelId ? ` invalidation_ref=${refOf(st.snapshot, st.invalidationLevelId)}` : '';
  return [`### SETUP tradeId=${st.tradeId} side=${st.side}${inv}`, st.triage, 'new events:', ...eventLines(st)].join('\n');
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
      .replace(/([+-]?\d+(?:\.\d+)?)%/g, (_m, v: string) => `${(Math.round(Number(v) * 4) / 4).toFixed(2)}%`))
    .join('\n\n');
}

const SIZE_WORDS = /\b(size|sizing|qty|quantity|contracts?|lots?|leverage|leveraged|notional|margin)\b/i;

/** The refs a setup may cite: what its snapshot prints, plus the structure events its alerts name. */
function citable(st: GuardianSetup, ref: string): boolean {
  if (resolveRef(st.snapshot, ref)) return true;
  return st.events.some((e) => e.structureId && (e.structureId === ref || refOf(st.snapshot, e.structureId) === ref));
}

/** Rule following (WP-24): one verdict per setup, known refs, the invalidation ref cited, no size, no stop price. */
export function guardianRules(b: GuardianBatch, out: GuardianOutput): string | null {
  const want = b.setups.map((s) => s.tradeId);
  const got = out.verdicts.map((v) => v.tradeId);
  if (got.length !== want.length || want.some((id) => got.filter((g) => g === id).length !== 1)) {
    return `give exactly one verdict per SETUP, for tradeIds ${want.join(', ')}`;
  }
  for (const v of out.verdicts) {
    const st = b.setups.find((s) => s.tradeId === v.tradeId)!;
    const unknown = v.cites.filter((c) => !citable(st, c));
    if (unknown.length) return `tradeId ${v.tradeId}: ${unknown.join(', ')} is not a ref printed for this SETUP`;
    if (st.invalidationLevelId) {
      const inv = refOf(st.snapshot, st.invalidationLevelId);
      if (!v.cites.includes(inv) && !v.cites.includes(st.invalidationLevelId)) return `tradeId ${v.tradeId}: cite the invalidation ref ${inv}`;
    }
    if (SIZE_WORDS.test(v.reason)) return `tradeId ${v.tradeId}: never mention position size, quantity, leverage or margin`;
    if (st.stopPrice) {
      const tick = st.snapshot.tickSize;
      if (extractNumbers(v.reason).some((n) => st.stopPrice!.sub(n.value).abs().lte(tick))) return `tradeId ${v.tradeId}: never quote the stop price; cite the stop's ref`;
    }
  }
  return null;
}

/** The free text of each verdict against what its setup showed: its views, its alert lines, its cited prices. */
function numbersOf(b: GuardianBatch, out: GuardianOutput) {
  return out.verdicts.map((v) => {
    const st = b.setups.find((s) => s.tradeId === v.tradeId)!;
    const a = allowedFor(st.snapshot, [st.triage, eventLines(st).join('\n')], v.cites);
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

