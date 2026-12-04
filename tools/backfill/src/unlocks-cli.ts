// Import a token unlock schedule into market.db (WP-15).
//   pnpm unlocks-import -- --file unlocks.csv [--source manual] [--data-dir ./data]
// Format: see unlocks.ts. Re-importing the same rows adds nothing.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { MarketRepo, openDb } from '@alpha/db';
import { parseUnlocksCsv } from './unlocks.ts';

const USAGE = 'usage: pnpm unlocks-import -- --file unlocks.csv [--source manual] [--data-dir ./data]';

function main(): void {
  const argv = process.argv.slice(2);
  const { values } = parseArgs({
    args: argv[0] === '--' ? argv.slice(1) : argv,
    options: { file: { type: 'string' }, source: { type: 'string', default: 'manual' }, 'data-dir': { type: 'string', default: './data' } },
    strict: true,
  });
  if (!values.file) throw new Error(USAGE);
  const { rows, errors } = parseUnlocksCsv(readFileSync(values.file, 'utf8'), values.source);
  if (errors.length) throw new Error(`nothing imported, fix the file first:\n${errors.map((e) => `  ${e}`).join('\n')}`);
  const repo = new MarketRepo(openDb(resolve(join(values['data-dir'], 'market.db')), 'market'));
  const added = repo.insertUnlocks(rows, Date.now());
  const coins = new Set(rows.map((r) => r.canonical));
  console.log(`unlocks: ${rows.length} rows for ${coins.size} coins read, ${added} new (source ${values.source})`);
  repo.db.close();
}

try {
  main();
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
