// The chart a plan card carries (WP-40): the card's timeframe candles, the levels the plan view prints (the snapshot's
// overlay), and the card's entry, stop and targets. The desk builds the spec; a ChartRenderer adapter draws it.
import { D, type Candle, type ChartRenderer, type ChartSpec, type Instrument, type InstrumentId, type Level } from '@alpha/core';
import type { CardRow } from '@alpha/db';

export interface DeskChart {
  renderer: ChartRenderer;
  /** the levels the plan view prints at t: `overlay(snapshot(...), 'plan').levels` */
  levels(i: InstrumentId, t: number): Level[];
  /** candles drawn, image size; defaults in CARD_CHART */
  bars?: number;
  width?: number;
  height?: number;
}

export const CARD_CHART = { bars: 120, width: 960, height: 540 } as const;

/** Plain words for level codes. Same words as the web desk (apps/web/src/chart/names.ts). */
const LEVEL_NAMES: Record<string, string> = {
  res: 'Resistance', sup: 'Support', swing_h: 'Swing high', swing_l: 'Swing low', pdh: "Yesterday's high", pdl: "Yesterday's low",
  pwh: "Last week's high", pwl: "Last week's low", sess_open: "Today's open", poc: 'Most traded price', vah: 'Value area top',
  val: 'Value area bottom', fvg: 'Open gap', entry: 'Entry', stop: 'Stop', target: 'Target',
};
/** kinds whose name already says the timeframe ("Yesterday's high"), so no tf is added */
const TF_IN_NAME = new Set(['pdh', 'pdl', 'pwh', 'pwl', 'sess_open', 'poc', 'vah', 'val']);
const TF_NAMES: Record<string, string> = { '1d': 'daily', '1w': 'weekly' };
/** plan-layer kinds: the card's own lines draw these */
const PLAN_KINDS = new Set(['entry', 'stop', 'target']);

/** "Resistance 4h", "Swing low daily", "Yesterday's high"; an unknown code prints as itself. */
export function levelLabel(l: Pick<Level, 'kind' | 'tf'>): string {
  const name = LEVEL_NAMES[l.kind] ?? l.kind;
  return TF_IN_NAME.has(l.kind) || !l.tf ? name : `${name} ${TF_NAMES[l.tf] ?? l.tf}`;
}

/** The chart spec for a stored card: numbers come from the card, never re-derived. */
export function cardChartSpec(
  card: CardRow, inst: Instrument | undefined, candles: Candle[], levels: Level[], size: { width: number; height: number },
): ChartSpec {
  const tf = (card.detail.tf as string | undefined) ?? candles[0]?.tf ?? '';
  const sym = inst?.venueSymbol ?? card.instrument;
  return {
    title: `${sym} ${tf} · ${card.side === 'long' ? 'LONG' : 'SHORT'} · ${card.familyVersionId ?? 'owner'} · paper`,
    candles,
    levels: levels.filter((l) => !PLAN_KINDS.has(l.kind)).map((l) => ({ id: l.id, kind: l.kind, price: l.price, label: levelLabel(l) })),
    plan: { entry: D(card.entryPrice), stop: D(card.stopPrice), targets: card.targetPrices.map((t) => D(t)) },
    width: size.width,
    height: size.height,
  };
}
