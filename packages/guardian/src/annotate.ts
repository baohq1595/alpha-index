// Guardian annotations (WP-24, design "Event-gated guardian"). After a tick, every trade with a new event goes to the
// LLM in one call, each as its triage view plus its events. The rule alert has already gone out: the annotation never
// holds it back. It follows as a reply to that alert, and the verdict is stored on the events. A trade whose alert the
// cooldown held back gets its verdict stored but no message. At a cap or on a failure nothing is sent: the rule
// alert stands alone, as before R2.
import type { Logger, OutboundMessage } from '@alpha/core';
import type { GuardianRepo } from '@alpha/db';
import type { BrokerStore, TradeRow } from '@alpha/broker';
import { guardianSpec, guardianVerdict, rFacts, type GuardianSetup, type Llm } from '@alpha/llm';
import { resolveRef, type Snapshot } from '@alpha/snapshot';
import { escapeHtml } from '@alpha/notify';
import type { FiredEvent, TickResult } from './guardian.ts';

export interface AnnotatorOptions {
  llm: Llm;
  events: GuardianRepo;
  store: BrokerStore;
  /** a trade's view: its snapshot (with the position and plan lines), triage text, invalidation level and stop */
  view: (tr: TradeRow) => Pick<GuardianSetup, 'snapshot' | 'triage' | 'invalidationLevelId' | 'stopPrice' | 'initialStop'> | undefined;
  notify: (m: OutboundMessage) => Promise<unknown>;
  log?: Logger;
}

export interface AnnotateResult {
  setups: number;
  source: 'none' | 'llm' | 'memo' | 'replay' | 'template';
  verdicts: number;
  replies: number;
}

/** The price behind a cited ref, rendered by code (the model never gives prices). */
function citeText(s: Snapshot, ref: string): string {
  const id = resolveRef(s, ref);
  const p = id && (s.levels.items.find((l) => l.id === id)?.price ?? s.structure.recent.find((e) => e.id === id)?.price);
  return p ? `${ref} ${p.toFixed()}` : ref;
}

export class GuardianAnnotator {
  constructor(private readonly o: AnnotatorOptions) {}

  async annotate(tick: TickResult): Promise<AnnotateResult> {
    const closed = new Set(tick.actions.map((a) => a.tradeId));
    const byTrade = new Map<string, FiredEvent[]>();
    for (const f of tick.fired) if (!closed.has(f.tradeId)) byTrade.set(f.tradeId, [...(byTrade.get(f.tradeId) ?? []), f]);

    const setups: GuardianSetup[] = [];
    for (const [tradeId, evs] of byTrade) {
      const tr = this.o.store.trade(tradeId);
      if (!tr || tr.state !== 'open') continue;
      let v: ReturnType<AnnotatorOptions['view']>;
      try {
        v = this.o.view(tr);
      } catch (err) {
        this.o.log?.warn({ tradeId, err: (err as Error).message }, 'guardian annotation: no view');
      }
      if (!v) continue;
      setups.push({
        tradeId, side: tr.side, ...v,
        events: evs.map((e) => {
          const sid = typeof e.detail.eventId === 'string' ? e.detail.eventId : undefined;
          const price = sid ? v.snapshot.structure.recent.find((x) => x.id === sid)?.price : undefined;
          return { id: e.id, kind: e.kind, text: e.text, ...(sid ? { structureId: sid } : {}), ...(price ? { price } : {}) };
        }),
      });
    }
    if (!setups.length) return { setups: 0, source: 'none', verdicts: 0, replies: 0 };

    // the verdict is a rule (guardian@3) and is stored whatever the LLM does; the note only explains it
    const verdictOf = new Map(setups.map((st) => [st.tradeId, guardianVerdict(st)]));
    const r = await this.o.llm.run(guardianSpec, { setups });
    const notes = r.value.notes;
    if (r.source === 'template' || !notes.length) {
      for (const st of setups) this.o.events.setVerdict(byTrade.get(st.tradeId)!.map((e) => e.id), verdictOf.get(st.tradeId)!, null);
      this.o.log?.info({ setups: setups.length, reason: r.reason }, 'guardian annotation: rules-only');
      return { setups: setups.length, source: 'template', verdicts: setups.length, replies: 0 };
    }
    const callId = r.callIds.at(-1)!;
    for (const st of setups) this.o.events.setVerdict(byTrade.get(st.tradeId)!.map((e) => e.id), verdictOf.get(st.tradeId)!, callId);

    // one reply per alert that went out, holding the verdicts of the trades in it
    let replies = 0;
    for (const sent of tick.sent) {
      const lines = notes
        .filter((v) => byTrade.get(v.tradeId)?.some((e) => sent.eventIds.includes(e.id)))
        .map((v) => {
          const st = setups.find((x) => x.tradeId === v.tradeId)!;
          const f = rFacts(st);
          const facts = f ? `\n<code>${f.open >= 0 ? '+' : ''}${f.open.toFixed(2)} R open · stop ${f.stopRoom.toFixed(2)} R away · ${f.locked >= 0 ? '+' : ''}${f.locked.toFixed(2)} R locked</code>` : '';
          const cites = v.cites.length ? `\n<code>${escapeHtml(v.cites.map((c) => citeText(st.snapshot, c)).join(' · '))}</code>` : '';
          return `<i>Copilot</i> · <b>${verdictOf.get(v.tradeId)}</b>: ${escapeHtml(v.reason)}${facts}${cites}`;
        });
      if (!lines.length) continue;
      try {
        await this.o.notify({ html: lines.join('\n'), severity: 'info', key: `annotation:${sent.key}`, replyTo: sent.key, audience: 'owner' });
        replies++;
      } catch (err) {
        this.o.log?.warn({ err: (err as Error).message, key: sent.key }, 'guardian annotation: reply failed');
      }
    }
    return { setups: setups.length, source: r.source, verdicts: setups.length, replies };
  }
}
