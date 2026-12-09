// Every family the desk knows. Registering one adds its version to family_versions (status `research`); the owner moves
// it to `paper`. Each family here is also run through the lookahead check in CI (test/lookahead.test.ts).
// WP-13 scanner families are registered in `research` only: the owner promotes them (the paper desk trades `paper`).
import type { SignalFamily } from '../types.ts';
import { confluence } from './confluence.ts';
import { dow } from './dow.ts';
import { htfCandle } from './htf_candle.ts';
import { oiSpike } from './oi_spike.ts';
import { pattern4h } from './pattern_4h.ts';
import { retailLs } from './retail_ls.ts';
import { retailLsV11 } from './retail_ls_1_1.ts';
import { trend } from './trend.ts';
import { trendV11 } from './trend_1_1.ts';
import { trendV12 } from './trend_1_2.ts';

export { trend, type TrendParams } from './trend.ts';
export { trendV11, type TrendV11Params } from './trend_1_1.ts';
export { trendV12, type TrendV12Params } from './trend_1_2.ts';
export { dow, type DowParams } from './dow.ts';
export { htfCandle, type HtfCandleParams } from './htf_candle.ts';
export { pattern4h, type Pattern4hParams } from './pattern_4h.ts';
export { oiSpike, type OiSpikeParams } from './oi_spike.ts';
export { confluence, type ConfluenceParams } from './confluence.ts';
export { retailLs, type RetailLsParams } from './retail_ls.ts';
export { retailLsV11, type RetailLsV11Params } from './retail_ls_1_1.ts';
export { dowReading, levelRejection, weekFromDays, weeklyShape, type AggCandle, type DowReading, type DowState, type WeeklyShape } from './shared.ts';

export const ALL_FAMILIES: readonly SignalFamily<unknown>[] = [
  trend as SignalFamily<unknown>,
  trendV11 as SignalFamily<unknown>,
  trendV12 as SignalFamily<unknown>,
  // after trend: one position per instrument across families, so trend keeps a coin both want
  retailLs as SignalFamily<unknown>,
  retailLsV11 as SignalFamily<unknown>,
  dow as SignalFamily<unknown>,
  htfCandle as SignalFamily<unknown>,
  pattern4h as SignalFamily<unknown>,
  oiSpike as SignalFamily<unknown>,
  confluence as SignalFamily<unknown>,
];
