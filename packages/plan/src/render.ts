// A plan card as Telegram HTML (design: approval card flow). Numbers come from the stored card, never re-derived.
import type { Instrument } from '@alpha/core';
import type { EventFacts } from '@alpha/snapshot';
import type { CardRow } from '@alpha/db';
import { escapeHtml } from '@alpha/notify';

const n = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? 'n/a' : v.toFixed(d));

const day = (t: number) => new Date(t).toISOString().slice(0, 10);

/** listing age, delisting notice and unlocks, as the risk engine judged them */
export function eventsText(e: EventFacts): string {
  const listed = e.listingAgeDays === null ? 'listing date unknown' : `listed ${Math.floor(e.listingAgeDays)} d ago`;
  const delist = e.delistNotice ? `<b>delisting notice</b>${e.delistAt ? ` (delist ${day(e.delistAt)})` : ''}` : 'no delisting notice';
  const unlock = e.unlockPct30d === null ? 'unlocks unknown (no schedule stored)'
    : e.nextUnlock ? `unlocks 30 d: team+investor ${e.unlockPct30d}% (next ${day(e.nextUnlock.at)} ${e.nextUnlock.pctSupply}% ${e.nextUnlock.kind})` : 'no unlock in 30 d';
  return `${listed} · ${delist} · ${unlock}`;
}

/** `resolved`: the card has its outcome (an edited card), so the validity line is left out. */
export function cardHtml(c: CardRow, inst?: Instrument, o: { resolved?: boolean } = {}): string {
  const sym = escapeHtml(inst?.venueSymbol ?? c.instrument);
  const mult = (c.detail.multipliers as Array<{ name: string; value: number }> | undefined) ?? [];
  const lines = [
    `<b>${c.side === 'long' ? 'LONG' : 'SHORT'} ${sym}</b> · ${escapeHtml(c.familyVersionId ?? (c.draftedBy === 'llm' ? 'chat' : 'owner'))} · paper`,
    `Entry <code>${escapeHtml(c.entryPrice)}</code> (market) · Stop <code>${escapeHtml(c.stopPrice)}</code>${c.targetPrices.length ? ` · Targets ${c.targetPrices.map((t) => `<code>${escapeHtml(t)}</code>`).join(', ')}` : ' · trailing, no target'}`,
    `Size <code>${escapeHtml(c.qty ?? 'n/a')}</code> · risk ${n(c.riskPct, 3)}% = <code>${escapeHtml(c.riskAmount ?? 'n/a')}</code> · ${c.leverage ?? 'n/a'}x, liq ≈ ${n(c.liqDistPct, 1)}% away`,
    `Expected cost ${n(c.expCostR, 3)} R · heat after ${n(c.detail.heatPct as number | null, 2)}%${mult.length ? ` · multipliers ${mult.map((m) => `${m.name} ${m.value}`).join(', ')}` : ''}`,
  ];
  // a chat card (WP-25) carries the thesis and invalidation it was drafted with
  if (typeof c.detail.thesis === 'string') lines.push(`Thesis: ${escapeHtml(c.detail.thesis)}`);
  if (typeof c.detail.invalidation === 'string') lines.push(`Invalid if: ${escapeHtml(c.detail.invalidation)}`);
  const ev = c.detail.events as EventFacts | undefined;
  if (ev) lines.push(`Events: ${eventsText(ev)}`);
  if (c.verdict === 'rejected') lines.push(`<b>Rejected:</b> ${c.rejectCodes.map(escapeHtml).join(', ')}`);
  else if (!o.resolved) lines.push(`Valid for ${Math.round((c.expiresAt - c.createdAt) / 60_000)} min; refused on approval if the price moved more than the drift limit.`);
  return lines.join('\n');
}
