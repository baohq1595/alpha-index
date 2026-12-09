import { DAY_MS, utcDay, type Logger, type OutboundMessage } from '@alpha/core';
import type { BriefRepo, BriefRow, BriefSlot } from '@alpha/db';
import type { Rendered } from '@alpha/snapshot';
import type { FeatureSpec, Llm, Parsed } from '../llm.ts';
import { printedNumbers } from '../numbers.ts';
import { briefTemplate } from '../templates.ts';
import { parseProse } from '../validate.ts';

/**
 * LLM briefs (design, F-briefs; WP-27). Twice a day the desk's rendered brief (`renderBrief`) goes to the model, which
 * writes a few plain lines about it. The prose passes the number check against the rendered block. At a cap, on a
 * failure or with the LLM off, the rendered brief itself is sent (the template, as before R2).
 */
export const BRIEF_PROMPT_VERSION = 'brief@1';

/** Scheduled slots in UTC: 07:05 and 19:05 ICT. */
export const BRIEF_SLOTS: ReadonlyArray<{ slot: Exclude<BriefSlot, 'adhoc'>; atMs: number }> = [
  { slot: 'am', atMs: 5 * 60_000 },
  { slot: 'pm', atMs: 12 * 3_600_000 + 5 * 60_000 },
];

export interface BriefIn {
  id: string;
  slot: BriefSlot;
  rendered: Rendered;
  /** the owner's brief (Telegram HTML, starts with <b>Brief): sent instead of the rendered block when the model is not used */
  owner?: string;
}

const SYSTEM = `You write the twice-daily brief of a personal crypto trading desk for its owner.

The input is a BRIEF block computed by the desk's engine: the risk-engine state, open trades, market sentiment, and one line per watched instrument (symbol, px_ref, 1d change %, 4h change %, 1d/4h structure, 1d ATR %, 8h funding, flags).

Write at most 8 short lines of plain text:
- first, one line on the desk: risk-engine state, open trades, sentiment;
- then up to 5 lines on the instruments that stand out (the biggest 1d or 4h moves, 1d and 4h structure that disagree, extreme funding, stale or delist flags), each starting with the symbol without its venue prefix;
- last, one line on what to watch next.

Rules:
- Quote only numbers printed in the BRIEF block, as printed. Never compute new numbers: no sums, averages, ranges or price targets.
- No buy or sell advice and no position sizes: the desk's rules and the owner decide trades.
- No markdown, no emojis, no headings.`;

const MAX_CHARS = 1500;

export const briefSpec: FeatureSpec<BriefIn, string> = {
  feature: 'brief',
  promptVersion: BRIEF_PROMPT_VERSION,
  // one brief per slot and day: a re-run of the slot replays it
  key: (b) => ({ eventId: b.id, renderVersion: b.rendered.renderVersion, snapshotHash: b.rendered.hash }),
  prompt: (b) => ({ system: SYSTEM, messages: [{ role: 'user', content: b.rendered.text }] }),
  parse: (res, b): Parsed<string> => {
    const p = parseProse(res, { printed: printedNumbers(b.rendered.text), prices: [] });
    if (!p.ok) return p;
    if (p.value.length > MAX_CHARS) return { ok: false, outcome: 'schema_fail', error: `the brief is ${p.value.length} characters; keep it under ${MAX_CHARS}` };
    if (/[*#`]|^\s*[-=]{3,}/m.test(p.value)) return { ok: false, outcome: 'schema_fail', error: 'write plain text: no markdown (*, #, `)' };
    return p;
  },
  template: (b, why) => b.owner ?? briefTemplate(b.rendered.text, why),
};

/** The scheduled slot due at `now` that has no brief yet today, if any. A slot missed by more than a slot is skipped. */
export function dueSlot(repo: BriefRepo, now: number): Exclude<BriefSlot, 'adhoc'> | undefined {
  const day = utcDay(now);
  const due = [...BRIEF_SLOTS].reverse().find((s) => now >= day + s.atMs);
  if (!due) return undefined;
  return repo.forSlot(due.slot, day, day + DAY_MS) ? undefined : due.slot;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The Telegram text of a brief: the model's lines, or the rendered brief in a code block. */
export function briefHtml(b: Pick<BriefRow, 'slot' | 'text' | 'source'>, title: string, owner?: string): string {
  // an owner brief is already Telegram HTML with its own title
  if (b.source === 'template' && b.text.startsWith('<b>Brief')) return b.text;
  if (b.source !== 'template' && owner) return `${owner}\n\n<b>Model read</b>\n${esc(b.text)}`;
  const head = `<b>Brief · ${esc(title)}</b>${b.source === 'template' ? ' <i>(template)</i>' : ''}`;
  return b.source === 'template' ? `${head}\n<pre>${esc(b.text)}</pre>` : `${head}\n${esc(b.text)}`;
}

/**
 * Make, store and send one brief. The brief is stored whatever happens; it is sent to the owner and the allowed
 * groups (/brief is a group command).
 */
export async function produceBrief(o: {
  llm: Llm;
  repo: BriefRepo;
  slot: BriefSlot;
  rendered: Rendered;
  /** the owner's brief (owner-brief.ts in the server): the template, and the head of a model brief */
  owner?: string;
  t: number;
  now: number;
  title: string;
  notify?: (m: OutboundMessage) => Promise<unknown>;
  log?: Logger;
}): Promise<BriefRow> {
  const id = o.slot === 'adhoc' ? `brief_adhoc_${o.t}` : `brief_${o.slot}_${new Date(utcDay(o.t)).toISOString().slice(0, 10)}`;
  const r = await o.llm.run(briefSpec, { id, slot: o.slot, rendered: o.rendered, ...(o.owner ? { owner: o.owner } : {}) });
  const row: BriefRow = {
    id, slot: o.slot, t: o.t, renderVersion: o.rendered.renderVersion, text: r.value,
    source: r.source === 'template' ? 'template' : 'llm',
    llmCallId: r.source === 'template' ? null : r.callIds.at(-1) ?? null,
    createdAt: o.now,
  };
  o.repo.insert(row);
  o.log?.info({ slot: o.slot, source: row.source, reason: r.reason, costUsd: r.costUsd }, 'brief');
  await o.notify?.({ html: briefHtml(row, o.title, o.owner), severity: 'info', key: `brief:${id}`, audience: 'owner_and_groups' });
  return row;
}
