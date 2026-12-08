// Backups by hand (the server takes them on its own every hour; see docs/runbooks/restore-from-backup.md).
//   pnpm backup list                       snapshots per database, newest first
//   pnpm backup check <file> [--quick]     the restore check: open read-only, integrity check, schema version
//   pnpm backup snapshot [--db paper]...   take a snapshot now (same folders and names as the server's job)
// DATA_DIR and BACKUP_DIR come from .env (as the server reads them), or --data-dir / --backup-dir.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { checkSnapshot, listSnapshots, snapshotDb } from '@alpha/db';

async function main(): Promise<number> {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const argv = process.argv.slice(2);
  const { values, positionals } = parseArgs({
    args: argv[0] === '--' ? argv.slice(1) : argv,
    options: { 'data-dir': { type: 'string' }, 'backup-dir': { type: 'string' }, db: { type: 'string', multiple: true }, quick: { type: 'boolean' } },
    allowPositionals: true, strict: true,
  });
  const dataDir = values['data-dir'] ?? (process.env.DATA_DIR || './data');
  const backupDir = values['backup-dir'] ?? (process.env.BACKUP_DIR || join(dataDir, 'backups'));
  const [cmd, file] = positionals;
  const names = values.db ?? ['paper', 'live', 'market'].filter((n) => existsSync(join(dataDir, `${n}.db`)));

  if (cmd === 'list') {
    const dbs = existsSync(backupDir) ? readdirSync(backupDir).filter((d) => d !== 'offsite-tmp') : [];
    for (const name of dbs) {
      const files = listSnapshots(join(backupDir, name), name);
      console.log(`${name}: ${files.length} snapshot(s) in ${join(backupDir, name)}`);
      for (const f of files) console.log(`  ${new Date(f.t).toISOString().slice(0, 16)}Z  ${(f.bytes / 1e6).toFixed(1).padStart(9)} MB  ${f.path}`);
    }
    if (!dbs.length) console.log(`no snapshots under ${backupDir}`);
    return 0;
  }
  if (cmd === 'check') {
    if (!file) throw new Error('usage: pnpm backup check <file> [--quick]');
    const r = await checkSnapshot(file, values.quick ? 'quick' : 'full');
    console.log(JSON.stringify({ file, ...r }, null, 1));
    return r.ok ? 0 : 1;
  }
  if (cmd === 'snapshot') {
    for (const name of names) {
      const s = await snapshotDb({ src: join(dataDir, `${name}.db`), dir: join(backupDir, name), name, t: Date.now(), check: name === 'market' ? 'quick' : 'full' });
      console.log(`${name}: ${s.path} (${(s.bytes / 1e6).toFixed(1)} MB, check ${s.check.messages[0]}, schema ${s.check.schemaVersion}, ${s.ms} ms)`);
    }
    return 0;
  }
  throw new Error('usage: pnpm backup list | check <file> [--quick] | snapshot [--db paper] [--data-dir d] [--backup-dir d]');
}

main().then((code) => process.exit(code), (err: unknown) => {
  console.error((err as Error).message ?? err);
  process.exit(1);
});
