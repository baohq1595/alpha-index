// Every family the desk knows. Registering one adds its version to family_versions (status `research`); the owner moves
// it to `paper`. Each family here is also run through the lookahead check in CI (test/lookahead.test.ts).
// WP-13 scanner families are registered in `research` only: the owner promotes them (the paper desk trades `paper`).
import type { SignalFamily } from '../types.ts';
import { dow } from './dow.ts';
import { trend } from './trend.ts';

export { trend, type TrendParams } from './trend.ts';
export { dow, type DowParams } from './dow.ts';
export { dowReading, type DowReading, type DowState } from './shared.ts';

export const ALL_FAMILIES: readonly SignalFamily<unknown>[] = [trend as SignalFamily<unknown>, dow as SignalFamily<unknown>];
