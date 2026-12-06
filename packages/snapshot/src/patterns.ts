// Candle patterns in views (WP-51, F13). The worker reports every TA-Lib CDL* function that fires on a bar; most of
// the 61 fire on ordinary bars (spinning top, high wave, long-legged doji), so views show only the classic reversal
// and continuation patterns below. The list is frozen per analysis version: a change makes a new render version.
// Patterns are chart and LLM context, never a signal (published tests find no stand-alone edge after costs).

export const CANDLE_PATTERNS_SHOWN: Readonly<Record<string, readonly string[]>> = {
  'analysis@1.0.0': [
    'CDL3BLACKCROWS', 'CDL3WHITESOLDIERS', 'CDLDARKCLOUDCOVER', 'CDLDOJI', 'CDLDRAGONFLYDOJI', 'CDLENGULFING',
    'CDLEVENINGSTAR', 'CDLGRAVESTONEDOJI', 'CDLHAMMER', 'CDLHANGINGMAN', 'CDLHARAMI', 'CDLINVERTEDHAMMER',
    'CDLMARUBOZU', 'CDLMORNINGSTAR', 'CDLPIERCING', 'CDLSHOOTINGSTAR',
  ],
};

/** The names a view shows for this analysis version, sorted; an unknown version shows none. */
export function shownPatterns(analysisVersion: string, names: readonly string[]): string[] {
  const allow = new Set(CANDLE_PATTERNS_SHOWN[analysisVersion] ?? []);
  return names.filter((n) => allow.has(n)).sort();
}

/** 'CDLENGULFING' → 'engulfing', 'CDL3WHITESOLDIERS' → '3whitesoldiers': what the render and the chart print. */
export const patternLabel = (name: string): string => name.replace(/^CDL/, '').toLowerCase();
