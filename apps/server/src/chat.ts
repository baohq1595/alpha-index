// The chat copilot's six tools (WP-25), implemented here and injected into @alpha/llm, which only declares them. All
// read-only: draft_plan_card asks the plan desk for a card, which the owner approves through the card flow.
import { pctFrom, type Instrument, type InstrumentId } from '@alpha/core';
import type { CardRepo, MarketRepo, NewsRepo } from '@alpha/db';
import type { BrokerStore } from '@alpha/broker';
import { newsDigest, type ChatTools } from '@alpha/llm';
import { cardHtml, positionsHtml, type ContextSources, type PlanDesk } from '@alpha/plan';
import { render, resolveRef, type Snapshot } from '@alpha/snapshot';

export interface ChatToolDeps {
  market: MarketRepo;
  news: NewsRepo;
  cards: CardRepo;
  now: () => number;
  /** the default venue for a bare symbol */
  venue: string;
  /** the snapshot of an instrument now, with its open position when there is one; throws when there is no data */
  snapshot(i: InstrumentId, now: number): Snapshot;
  /** the paper desk; absent when this process runs none */
  desk?: { plan: PlanDesk; store: BrokerStore; sources: ContextSources };
}

const strip = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const day = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');

export function chatTools(d: ChatToolDeps): ChatTools {
  /** BTCUSDT, btc or binance-usdm:BTCUSDT → a known instrument */
  const resolve = (symbol: string): Instrument => {
    const s = symbol.toUpperCase();
    const ids = s.includes(':') ? [symbol] : [`${d.venue}:${s}`, `${d.venue}:${s}USDT`];
    for (const id of ids) {
      const i = d.market.instrument(id as InstrumentId);
      if (i) return i;
    }
    throw new Error(`unknown symbol ${symbol} on ${d.venue}`);
  };

  return {
    async get_snapshot({ symbol, view }) {
      const i = resolve(symbol);
      return { content: render(d.snapshot(i.id, d.now()), view).text };
    },

    async get_series({ symbol, tf, fields, bars }) {
      const i = resolve(symbol);
      const now = d.now();
      const candles = d.market.lastCandles(i.id, tf, bars, now, now);
      if (!candles.length) return { content: `no ${tf} bars for ${i.venueSymbol}` };
      const anchor = candles.at(-1)!.close;
      const rows = candles.map((c) => [day(c.openTime), ...fields.map((f) => (f === 'volume' ? c.volume.toFixed() : pctFrom(c[f], anchor).toFixed(2)))].join(','));
      return { content: [`${i.venueSymbol} ${tf}, anchor = last close ${anchor.toFixed()}; prices in % from the anchor`, `open_time,${fields.join(',')}`, ...rows].join('\n') };
    },

    async get_positions_and_plans() {
      const now = d.now();
      const pos = d.desk ? strip(positionsHtml(d.desk.sources, d.desk.store, now)) : 'no paper desk in this process';
      const pending = d.cards.recent(50).filter((c) => c.status === 'pending' && c.expiresAt > now);
      const cards = pending.map((c) => `${c.id} ${c.side.toUpperCase()} ${c.instrument} entry ${c.entryPrice} stop ${c.stopPrice} targets ${c.targetPrices.join('/') || 'none'} risk ${c.riskPct ?? 'n/a'}% expires ${day(c.expiresAt)}`);
      return { content: `${pos}\n\nPending cards: ${cards.length}${cards.length ? `\n${cards.join('\n')}` : ''}` };
    },

    async get_journal({ symbol, n }) {
      if (!d.desk) return { content: 'no paper desk in this process' };
      const now = d.now();
      const want = symbol ? resolve(symbol).venueSymbol : undefined;
      const trades = d.desk.store.closedTrades(now - 365 * 86_400_000, now).filter((t) => !want || t.symbol === want).sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0)).slice(0, n);
      if (!trades.length) return { content: `no closed trades${want ? ` on ${want}` : ''}` };
      return {
        content: ['closed,symbol,side,net_r,exit,followed_plan,family', ...trades.map((t) =>
          [day(t.closedAt ?? 0), t.symbol, t.side, t.netR?.toFixed(2) ?? 'n/a', t.exitReason ?? 'n/a', t.followedPlan === null ? 'n/a' : t.followedPlan ? 'yes' : 'no', t.familyVersionId ?? 'owner'].join(','))].join('\n'),
      };
    },

    async get_news_digest({ symbol, hours }) {
      const canonical = symbol ? resolve(symbol).canonical : null;
      return { content: JSON.stringify(newsDigest(d.news, canonical, hours, d.now())) };
    },

    async draft_plan_card({ symbol, side, stop_ref, target_refs, thesis, invalidation }) {
      if (!d.desk) return { content: 'refused: no paper desk in this process' };
      const i = resolve(symbol);
      const now = d.now();
      // the refs the model read in a view → the full level ids of the snapshot now
      const s = d.snapshot(i.id, now);
      const ids = [stop_ref, ...target_refs].map((r) => resolveRef(s, r));
      if (ids.some((x) => !x)) return { content: `refused: NO_LEVEL: ${[stop_ref, ...target_refs].filter((_, k) => !ids[k]).join(', ')} is not a ref in the current ${i.venueSymbol} snapshot; call get_snapshot again` };
      const out = await d.desk.plan.draftFromLevels({ instrument: i.id, side, stopLevelId: ids[0]!, targetLevelIds: ids.slice(1) as string[], thesis, invalidation });
      if (!out.card) return { content: `refused: ${out.skipped ?? 'no card'}` };
      const c = out.card;
      const lines = [
        `card ${c.id}: ${c.verdict === 'ok' ? 'accepted by the risk engine, sent to the owner for approval' : `rejected by the risk engine: ${c.rejectCodes.join(', ')}`}`,
        `${c.side} ${i.venueSymbol} entry ${c.entryPrice} (market) stop ${c.stopPrice} targets ${c.targetPrices.join(', ')}`,
        `size ${c.qty ?? 'n/a'} risk ${c.riskPct ?? 'n/a'}% = ${c.riskAmount ?? 'n/a'} leverage ${c.leverage ?? 'n/a'}x expected cost ${c.expCostR ?? 'n/a'} R`,
      ];
      return { content: lines.join('\n'), html: cardHtml(c, i) };
    },
  };
}
