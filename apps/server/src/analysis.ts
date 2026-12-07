import type { Clock, Logger } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';
import { AnalysisService, buildLevels } from '@alpha/analysis';
import { TalibPyEngine } from '@alpha/adapter-analysis-talib-py';
import type { AnalysisHook } from './runtime.ts';

/** analysis@x.y.z on the TA-Lib Python worker; analysis is STALE (healthy=false) while the worker is down. */
export function talibAnalysis(market: MarketRepo, o: { cmd: string; version: string; clock: Clock; log: Logger }): AnalysisHook {
  const engine = new TalibPyEngine({
    command: o.cmd.split(/\s+/).filter(Boolean),
    onDown: (reason) => o.log.warn({ reason }, 'analysis worker down: analysis STALE'),
    onUp: () => o.log.info('analysis worker up'),
    onStderr: (line) => o.log.debug({ worker: line }, 'analysis worker stderr'),
  });
  const service = new AnalysisService({ repo: market, engine, clock: o.clock, version: o.version, spec: () => engine.spec(), logger: o.log });
  let ready: Promise<void> | null = null;
  return {
    healthy: () => engine.healthy,
    async onBarClose(instrument, tf, t) {
      ready ??= service.init().catch((err: unknown) => { ready = null; throw err; });
      await ready;
      await service.onBarClose(instrument, tf, t);
    },
    levels: (input) => buildLevels(input),
    close: () => engine.close(),
    // the radar's features come from the same worker process (op `attention`, radar@1.0.0)
    engine,
  };
}
