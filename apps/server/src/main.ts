import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createLogger, loadConfig, registerSecrets, secretValues, systemClock, ConfigError } from '@alpha/core';
import { createRuntime } from './runtime.ts';
import { talibAnalysis } from './analysis.ts';

if (existsSync('.env')) process.loadEnvFile('.env');

let cfg;
try {
  cfg = loadConfig(process.env);
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(`invalid configuration:\n${err.message}`);
    process.exit(2);
  }
  throw err;
}
registerSecrets(secretValues(cfg));
const log = createLogger({ level: cfg.LOG_LEVEL, name: 'server' });
const webDist = fileURLToPath(new URL('../../web/dist', import.meta.url));

const rt = createRuntime(cfg, {
  clock: systemClock, log,
  analysis: (market) => talibAnalysis(market, { cmd: cfg.ANALYSIS_WORKER_CMD, version: cfg.ANALYSIS_VERSION, clock: systemClock, log }),
  ...(existsSync(webDist) ? { webDist } : {}),
});

const shutdown = (sig: string) => {
  log.info({ sig }, 'shutting down');
  void rt.stop().then(() => process.exit(0), (err) => { log.error({ err }, 'shutdown failed'); process.exit(1); });
};
process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
await rt.start();
