import { analysisEngineContract } from '@alpha/contract-tests';
import { TalibPyEngine } from '../src/index.ts';
import { loadBars } from './helpers.ts';

// spawns the real worker (uv run --frozen --project apps/analysis-worker worker)
analysisEngineContract('analysis-talib-py', {
  make: () => new TalibPyEngine(),
  bars: loadBars('BTCUSDT'),
  version: 'analysis@1.0.0',
  window: 1000,
});
