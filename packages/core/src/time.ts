export const TIMEFRAMES = ['15m', '1h', '4h', '1d', '1w'] as const;
export type Tf = (typeof TIMEFRAMES)[number];

const MIN = 60_000;
export const TF_MS: Record<Tf, number> = {
  '15m': 15 * MIN,
  '1h': 60 * MIN,
  '4h': 240 * MIN,
  '1d': 1440 * MIN,
  '1w': 7 * 1440 * MIN,
};

export const isTf = (s: string): s is Tf => (TIMEFRAMES as readonly string[]).includes(s);

/** Open time of the bar that contains t. Weekly bars open on Monday 00:00 UTC (Binance convention). */
export function barOpen(tf: Tf, t: number): number {
  if (tf === '1w') {
    const MONDAY_OFFSET = 4 * 1440 * MIN; // 1970-01-01 was a Thursday
    return Math.floor((t - MONDAY_OFFSET) / TF_MS['1w']) * TF_MS['1w'] + MONDAY_OFFSET;
  }
  return Math.floor(t / TF_MS[tf]) * TF_MS[tf];
}

/** Close time (inclusive, Binance style: open + len - 1) of the bar that contains t. */
export const barClose = (tf: Tf, t: number): number => barOpen(tf, t) + TF_MS[tf] - 1;

/** Close time of the last bar fully closed at t. */
export const lastClosedBarClose = (tf: Tf, t: number): number => barOpen(tf, t) - 1;

export const DAY_MS = 1440 * MIN;
export const utcDay = (t: number): number => Math.floor(t / DAY_MS) * DAY_MS;
