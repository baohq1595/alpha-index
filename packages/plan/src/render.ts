// A plan card as Telegram HTML (design: approval card flow). Numbers come from the stored card, never re-derived.
import type { Instrument } from '@alpha/core';
import type { CardRow } from '@alpha/db';
import { escapeHtml } from '@alpha/notify';

const n = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? 'n/a' : v.toFixed(d));

export function cardHtml(c: CardRow, inst?: Instrument): string {
  const sym = escapeHtml(inst?.venueSymbol ?? c.instrument);
  const mult = (c.detail.multipliers as Array<{ name: string; value: number }> | undefined) ?? [];
  const lines = [
    `<b>${c.side === 'long' ? 'LONG' : 'SHORT'} ${sym}</b> · ${escapeHtml(c.familyVersionId ?? 'owner')} · paper`,
    `Entry <code>${escapeHtml(c.entryPrice)}</code> (market) · Stop <code>${escapeHtml(c.stopPrice)}</code>${c.targetPrices.length ? ` · Targets ${c.targetPrices.map((t) => `<code>${escapeHtml(t)}</code>`).join(', ')}` : ' · trailing, no target'}`,
    `Size <code>${escapeHtml(c.qty ?? 'n/a')}</code> · risk ${n(c.riskPct, 3)}% = <code>${escapeHtml(c.riskAmount ?? 'n/a')}</code> · ${c.leverage ?? 'n/a'}x, liq ≈ ${n(c.liqDistPct, 1)}% away`,
    `Expected cost ${n(c.expCostR, 3)} R · heat after ${n(c.detail.heatPct as number | null, 2)}%${mult.length ? ` · multipliers ${mult.map((m) => `${m.name} ${m.value}`).join(', ')}` : ''}`,
  ];
  if (c.verdict === 'rejected') lines.push(`<b>Rejected:</b> ${c.rejectCodes.map(escapeHtml).join(', ')}`);
  else lines.push(`Valid for ${Math.round((c.expiresAt - c.createdAt) / 60_000)} min; refused on approval if the price moved more than the drift limit.`);
  return lines.join('\n');
}
