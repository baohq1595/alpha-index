// One live fetch of the Fear & Greed index (public, no key; sends no user data):
//   pnpm exec tsx adapters/ctx-fear-greed/scripts/smoke.ts
import { createLogger, MARKET_WIDE, systemClock } from '@alpha/core';
import { FearGreedSource } from '../src/index.ts';

const src = new FearGreedSource({ clock: systemClock, logger: createLogger({ level: 'debug', name: 'smoke' }) });
const block = await src.fetch(MARKET_WIDE, systemClock.now());
console.log(JSON.stringify({ block, asOfIso: block && new Date(block.asOf).toISOString() }));
