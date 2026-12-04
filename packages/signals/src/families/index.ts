// Every family the desk knows. Registering one adds its version to family_versions (status `research`); the owner moves
// it to `paper`. Each family here is also run through the lookahead check in CI (test/lookahead.test.ts).
// WP-12 adds trend@1.0.0; WP-13 ports the scanners.
import type { SignalFamily } from '../types.ts';

export const ALL_FAMILIES: readonly SignalFamily<unknown>[] = [];
