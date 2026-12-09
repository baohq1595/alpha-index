// Thesis templates: one per signal family, one per owner setup (the web ticket's "Setup" choice). The working tests,
// bases and budgets are starting values fixed before the replay; the modes come from it
// (docs/evaluation/thesis-2026-12/report.md, apps/server/scripts/thesis-shadow.ts, 9 Dec 2026):
//   - families: no check beat holding to the stop/trail/time exit net of costs (30 tests, 813-17,766 trades each),
//     so every family check is 'shadow': shown on the trade, never an alert. The plan of record is the exit template.
//   - attention runs (17,271 hourly volume-spike pops, the proxy for radar trades): held to 72h they lost 0.06R;
//     closing on gave_back (+0.11R, 95% CI +0.02..+0.19) or trend_turned (+0.07R, +0.01..+0.14) beat holding, both
//     periods. Neither beat random exits at the same hour at 95%: the lesson is "leave attention runs early", and these
//     two mark reasonable moments. origin_lost was neutral (−0.005R), kept as the thesis' own definition of wrong.
//   - wick bases cost R (pattern_4h origin_lost −0.04R, CI below 0): the owner's reversal setup records it only.
import type { CheckId, CheckMode, SetupType, ThesisTemplate } from './thesis.ts';

const SHADOW: Partial<Record<CheckId, CheckMode>> = {
  origin_lost: 'shadow', not_working: 'shadow', swing_broken: 'shadow', gave_back: 'shadow', trend_turned: 'shadow', radar_late: 'shadow',
};
/** the owner's 4h setups: the base is the hypothesis' own "wrong", the rest is recorded */
const BASE_ONLY: Partial<Record<CheckId, CheckMode>> = { ...SHADOW, origin_lost: 'alert', radar_late: 'alert' };

export const FAMILY_THESES: Record<string, ThesisTemplate> = {
  trend: {
    id: 'trend', setup: 'breakout', tf: '1d', because: 'A daily close beyond the 50-day channel starts a trend that keeps running',
    working: { minMfeR: 1, byBars: 10 }, budget: null, origin: { bars: 1, trigger: 'close' }, modes: SHADOW,
  },
  dow: {
    id: 'dow', setup: 'trend', tf: '1d', because: 'The daily structure turned: higher highs and higher lows (or the reverse) carry on',
    working: { minMfeR: 1, byBars: 10 }, budget: null, origin: { bars: 3, trigger: 'close' }, modes: SHADOW,
  },
  htf_candle: {
    id: 'htf_candle', setup: 'breakout', tf: '1d', because: "The weekly candle's signal carries into the next days",
    working: { minMfeR: 1, byBars: 5 }, budget: null, origin: { bars: 1, trigger: 'close' }, modes: SHADOW,
  },
  confluence: {
    id: 'confluence', setup: 'trend', tf: '1d', because: 'Several independent reasons agree on the direction',
    working: { minMfeR: 1, byBars: 10 }, budget: null, origin: { bars: 3, trigger: 'close' }, modes: SHADOW,
  },
  pattern_4h: {
    id: 'pattern_4h', setup: 'reversal', tf: '4h', because: 'The 4h wick rejected a level; price moves away from it',
    working: { minMfeR: 1, byBars: 6 }, budget: 'soft', origin: { bars: 1, trigger: 'wick' }, modes: SHADOW,
  },
  retail_ls: {
    id: 'retail_ls', setup: 'squeeze', tf: '1d', because: 'Retail is crowded short; the squeeze lifts price within a week',
    working: { minMfeR: 0.5, byBars: 4 }, budget: 'soft', origin: { bars: 3, trigger: 'close' }, modes: SHADOW,
  },
  oi_spike: {
    id: 'oi_spike', setup: 'event', tf: '1h', because: 'Fresh positioning (an open-interest surge) drives the next move',
    working: { minMfeR: 0.5, byBars: 6 }, budget: 'hard', origin: { bars: 3, trigger: 'close' }, modes: SHADOW,
  },
};

/** the web ticket's setups (owner and chat trades) */
export const OWNER_SETUPS: Record<'event' | 'breakout' | 'pullback' | 'reversal', ThesisTemplate> = {
  event: {
    id: 'setup:event', setup: 'event', tf: '1h', because: 'Attention or news is pulling money in; the move runs within a day',
    working: { minMfeR: 1, byBars: 24 }, budget: 'soft', origin: { bars: 6, trigger: 'close' },
    modes: { swing_broken: 'shadow' }, hard: ['gave_back', 'trend_turned'],
  },
  breakout: {
    id: 'setup:breakout', setup: 'breakout', tf: '4h', because: 'Price broke out of a range and keeps going',
    working: { minMfeR: 1, byBars: 6 }, budget: 'soft', origin: { bars: 1, trigger: 'close' }, modes: BASE_ONLY,
  },
  pullback: {
    id: 'setup:pullback', setup: 'pullback', tf: '4h', because: 'A pullback in a trend ends here and the trend resumes',
    working: { minMfeR: 1, byBars: 6 }, budget: 'soft', origin: { bars: 3, trigger: 'close' }, modes: BASE_ONLY,
  },
  reversal: {
    id: 'setup:reversal', setup: 'reversal', tf: '4h', because: 'A level rejected price; it moves away from the level',
    working: { minMfeR: 1, byBars: 4 }, budget: 'soft', origin: { bars: 1, trigger: 'wick' }, modes: { ...SHADOW, radar_late: 'alert' },
  },
};
export type OwnerSetup = keyof typeof OWNER_SETUPS;
export const isOwnerSetup = (x: unknown): x is OwnerSetup => typeof x === 'string' && x in OWNER_SETUPS;

/**
 * The template for a trade: its family's, else the setup the owner picked on the ticket (card detail.setup), else
 * 'event' for a 1h idea (a radar coin, a chat card on 1h) and 'breakout' for a 4h or daily one.
 */
export function thesisTemplate(familyVersionId: string | null, detail?: Record<string, unknown> | null): ThesisTemplate {
  const fam = familyVersionId?.split('@')[0];
  if (fam && FAMILY_THESES[fam]) return FAMILY_THESES[fam];
  if (isOwnerSetup(detail?.setup)) return OWNER_SETUPS[detail.setup];
  return detail?.tf === '4h' || detail?.tf === '1d' ? OWNER_SETUPS.breakout : OWNER_SETUPS.event;
}

/** the because text a card carries: the owner's words on the ticket, or the chat model's thesis */
export function cardBecause(detail?: Record<string, unknown> | null): string | null {
  const v = detail?.because ?? detail?.thesis;
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : null;
}

export const SETUP_WORDS: Record<SetupType, string> = {
  event: 'event / attention run', breakout: 'breakout', pullback: 'trend pullback', reversal: 'level rejection', trend: 'trend', squeeze: 'squeeze',
};
