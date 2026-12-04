import { parseArgs } from 'node:util';
import { isTf, type Tf } from '@alpha/core';

export interface CliArgs {
  venue: string;
  tfs: Tf[];
  since: number;
  symbols?: string[];
  quote: string;
  dataDir: string;
  testnet: boolean;
  concurrency: number;
  universe: boolean;
  archive: boolean;
  report: number;
}

export const USAGE = `usage: pnpm backfill -- --venue <venue id> --tf 1h,4h,1d --since 2021-01-01 [--symbols BTCUSDT,ETHUSDT]
       [--quote USDT] [--data-dir ./data] [--testnet] [--concurrency 4] [--no-universe] [--no-archive] [--report 50]`;

export function parseCli(argv: string[]): CliArgs {
  const args = argv[0] === '--' ? argv.slice(1) : argv; // `pnpm backfill -- ...` may pass the separator through
  const { values } = parseArgs({
    args,
    options: {
      venue: { type: 'string' },
      tf: { type: 'string', default: '1h,4h,1d' },
      since: { type: 'string', default: '2021-01-01' },
      symbols: { type: 'string' },
      quote: { type: 'string', default: 'USDT' },
      'data-dir': { type: 'string', default: './data' },
      testnet: { type: 'boolean', default: false },
      concurrency: { type: 'string', default: '4' },
      'no-universe': { type: 'boolean', default: false },
      'no-archive': { type: 'boolean', default: false },
      report: { type: 'string', default: '50' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
  });
  if (values.help || !values.venue) throw new Error(USAGE);
  const tfs = values.tf.split(',').map((s) => s.trim());
  const bad = tfs.filter((s) => !isTf(s));
  if (bad.length) throw new Error(`unknown timeframe(s): ${bad.join(', ')}\n${USAGE}`);
  const since = Date.parse(values.since.length === 10 ? `${values.since}T00:00:00Z` : values.since);
  if (!Number.isFinite(since)) throw new Error(`bad --since: ${values.since}`);
  return {
    venue: values.venue,
    tfs: tfs as Tf[],
    since,
    ...(values.symbols ? { symbols: values.symbols.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) } : {}),
    quote: values.quote,
    dataDir: values['data-dir'],
    testnet: values.testnet,
    concurrency: Math.max(1, Number(values.concurrency) || 4),
    universe: !values['no-universe'],
    archive: !values['no-archive'],
    report: Number(values.report) || 50,
  };
}
