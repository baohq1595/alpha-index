// Plain-language names for the analysis engine's level and event codes. The codes (res, swing_h, fvg_filled...) and
// the L/E ids stay what the render and the copilot use; the desk shows people words, with the id in a tooltip.

const LEVEL_NAMES: Record<string, { name: string; about: string }> = {
  res: { name: 'Resistance', about: 'Price turned down near here more than once; sellers tend to show up.' },
  sup: { name: 'Support', about: 'Price turned up near here more than once; buyers tend to show up.' },
  swing_h: { name: 'Swing high', about: 'The latest confirmed peak on this timeframe.' },
  swing_l: { name: 'Swing low', about: 'The latest confirmed trough on this timeframe.' },
  pdh: { name: "Yesterday's high", about: "The previous day's highest price." },
  pdl: { name: "Yesterday's low", about: "The previous day's lowest price." },
  pwh: { name: "Last week's high", about: "The previous week's highest price." },
  pwl: { name: "Last week's low", about: "The previous week's lowest price." },
  sess_open: { name: "Today's open", about: 'The price the UTC day opened at.' },
  poc: { name: 'Most traded price', about: "The price where most of yesterday's volume traded (point of control)." },
  vah: { name: 'Value area top', about: "Top of the range that held 70% of yesterday's volume." },
  val: { name: 'Value area bottom', about: "Bottom of the range that held 70% of yesterday's volume." },
  fvg: { name: 'Open gap', about: 'A fast move left a price gap (fair value gap) that has not been filled; price often comes back to it.' },
  entry: { name: 'Entry', about: 'Planned entry price.' },
  stop: { name: 'Stop', about: 'Planned stop-loss price.' },
  target: { name: 'Target', about: 'Planned take-profit price.' },
};

const EVENT_NAMES: Record<string, { name: string; about: string }> = {
  bos_up: { name: 'Break up', about: 'Closed above the last swing high: the uptrend continues (break of structure).' },
  bos_down: { name: 'Break down', about: 'Closed below the last swing low: the downtrend continues (break of structure).' },
  choch_up: { name: 'Turn up', about: 'First close above a swing high after a downtrend: the trend may be turning up (change of character).' },
  choch_down: { name: 'Turn down', about: 'First close below a swing low after an uptrend: the trend may be turning down (change of character).' },
  fvg_up: { name: 'Gap up', about: 'A fast move up left a price gap.' },
  fvg_down: { name: 'Gap down', about: 'A fast move down left a price gap.' },
  fvg_filled: { name: 'Gap filled', about: 'Price came back and closed an earlier gap.' },
  sweep_high: { name: 'Swept a high', about: 'Wicked above a high and closed back below: stops above were taken.' },
  sweep_low: { name: 'Swept a low', about: 'Wicked below a low and closed back above: stops below were taken.' },
  swing_high: { name: 'Peak', about: 'A confirmed swing high.' },
  swing_low: { name: 'Trough', about: 'A confirmed swing low.' },
};

/** TA-Lib candlestick patterns the views show (analysis@1.0.0's list, WP-51). */
const PATTERN_NAMES: Record<string, string> = {
  CDL3BLACKCROWS: 'Three black crows', CDL3WHITESOLDIERS: 'Three white soldiers', CDLDARKCLOUDCOVER: 'Dark cloud cover',
  CDLDOJI: 'Doji', CDLDRAGONFLYDOJI: 'Dragonfly doji', CDLENGULFING: 'Engulfing', CDLEVENINGSTAR: 'Evening star',
  CDLGRAVESTONEDOJI: 'Gravestone doji', CDLHAMMER: 'Hammer', CDLHANGINGMAN: 'Hanging man', CDLHARAMI: 'Harami',
  CDLINVERTEDHAMMER: 'Inverted hammer', CDLMARUBOZU: 'Marubozu', CDLMORNINGSTAR: 'Morning star', CDLPIERCING: 'Piercing line',
  CDLSHOOTINGSTAR: 'Shooting star',
};

const TF_NAMES: Record<string, string> = { '1d': 'daily', '1w': 'weekly' };

export const tfName = (tf: string): string => TF_NAMES[tf] ?? tf;
export const levelName = (kind: string): string => LEVEL_NAMES[kind]?.name ?? kind;
export const levelAbout = (kind: string): string => LEVEL_NAMES[kind]?.about ?? '';
export const eventName = (kind: string): string => EVENT_NAMES[kind]?.name ?? kind;
export const patternName = (name: string): string => PATTERN_NAMES[name] ?? name.replace(/^CDL/, '').toLowerCase();
export const eventAbout = (kind: string): string => EVENT_NAMES[kind]?.about ?? '';

const decimals = (s: string): number => (s.includes('.') ? s.split('.')[1]!.length : 0);

/** The most decimals among some prices: mark prices carry 8, levels carry the venue's tick. */
export const priceDecimals = (prices: string[]): number | undefined => (prices.length ? Math.max(...prices.map(decimals)) : undefined);

/**
 * Prices with thousands separators ("51068.4" → "51,068.4"), at `dp` decimals when given (to show a mark price at
 * the tick's precision), else at the decimals the string has.
 */
export function formatPrice(p: string | number, dp?: number): string {
  const s = String(p);
  const n = Number(s);
  if (!Number.isFinite(n)) return s;
  const d = dp ?? decimals(s);
  if (Math.abs(n) < 1) return n.toFixed(d); // tiny prices: no grouping
  return n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}
