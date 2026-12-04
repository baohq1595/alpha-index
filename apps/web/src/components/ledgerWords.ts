// Plain words for the edge ledger: what each promotion-gate check asks, and the family statuses.
import type { FamilyStatus, GateCheck } from '../api/types';

export const GATE_WORDS: Record<GateCheck['name'], string> = {
  ci_low: 'Average result above 0 R even in the bad case (lower end of the 95% range)',
  placebo: 'Beats at least 95% of random entries with the same exits and costs',
  alpha: 'Earns more than just holding BTC would explain (alpha above 0)',
  dsr: 'Still convincing after counting every variant tried (deflated Sharpe at least 0.95)',
  costs_2x: 'Still profitable if trading costs were double',
  sample_size: 'Enough trades to trust the average',
};

export const STATUS_WORDS: Record<FamilyStatus, string> = {
  research: 'Research (backtests only)',
  paper: 'Paper trading',
  live_half: 'Live, half size',
  live: 'Live',
  paused: 'Paused',
  killed: 'Stopped',
};

export const KILL_WORDS: Record<'kill' | 'pause' | 'half', string> = {
  kill: 'Stop it: results say there is no edge',
  pause: 'Pause it: the losing streak is worse than the backtest ever showed',
  half: 'Halve its size: results are well below the backtest',
};

export function checkValue(c: GateCheck): string {
  if (c.value === null || !Number.isFinite(c.value)) return 'not measured';
  if (c.name === 'placebo') return `${c.value.toFixed(0)}th percentile`;
  if (c.name === 'sample_size') return `${c.value} of ${Number.isFinite(c.threshold) ? c.threshold : 'n/a (average not positive)'}`;
  if (c.name === 'alpha') return `${(c.value * 100).toFixed(1)}% a year`;
  if (c.name === 'dsr') return c.value.toFixed(2);
  return `${c.value >= 0 ? '+' : ''}${c.value.toFixed(2)} R`;
}
