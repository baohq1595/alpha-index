// The TypeScript ledger's family statistics for a trading DB, as JSON (the TS side of the WP-19 check). Read-only.
//   node --import tsx tools/ledger-check/src/cli.ts --trading-db <path> --market-db <path> [--family trend@1.0.0]
//     [--from 2021-01-01] [--to 2025-11-01] [--risk-pct 0.5] [--n-trials N] [--placebo 1000] [--bootstrap 10000] [--seed 1]
//     [--trial-sharpes 0.03,0.05] [--out file]
// `pnpm ledger-check` runs this and the Python sidecar on the same DBs and compares them (tools/ledger-sidecar).
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { exportLedger } from './export.ts';

function main(): void {
  const argv = process.argv.slice(2);
  const { values } = parseArgs({
    args: argv[0] === '--' ? argv.slice(1) : argv,
    options: {
      'trading-db': { type: 'string' }, 'market-db': { type: 'string' }, family: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' },
      'risk-pct': { type: 'string' }, 'n-trials': { type: 'string' }, placebo: { type: 'string' }, bootstrap: { type: 'string' }, seed: { type: 'string' },
      'trial-sharpes': { type: 'string' }, out: { type: 'string' },
    },
    strict: true,
  });
  if (!values['trading-db'] || !values['market-db']) throw new Error('usage: --trading-db <path> --market-db <path> [--family <version>] [--out <file>]');
  const opt = (k: keyof typeof values) => (values[k] === undefined ? undefined : Number(values[k]));
  const out = exportLedger({
    tradingDb: values['trading-db'], marketDb: values['market-db'],
    ...(values.family ? { family: values.family } : {}), ...(values.from ? { from: values.from } : {}), ...(values.to ? { to: values.to } : {}),
    riskPct: opt('risk-pct'), nTrials: opt('n-trials'), placebo: opt('placebo'), bootstrap: opt('bootstrap'), seed: opt('seed'),
    ...(values['trial-sharpes'] ? { trialSharpes: values['trial-sharpes'] } : {}),
  });
  const json = JSON.stringify(out, null, 1);
  if (values.out) writeFileSync(values.out, json);
  else process.stdout.write(json + '\n');
}

try {
  main();
} catch (err: unknown) {
  console.error((err as Error).stack ?? err);
  process.exit(1);
}
