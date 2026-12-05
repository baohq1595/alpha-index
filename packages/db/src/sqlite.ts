import { existsSync, readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { AppError } from '@alpha/core';

export type DbKind = 'market' | 'trading';
export type Db = DatabaseSync;
export type Param = SQLInputValue;

const MIGRATIONS_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

export interface Migration { version: number; name: string; sql: string }

export function loadMigrations(kind: DbKind, root = MIGRATIONS_ROOT): Migration[] {
  const dir = join(root, kind);
  return readdirSync(dir)
    .filter((f) => /^\d{4}_.+\.sql$/.test(f))
    .sort()
    .map((f) => ({ version: Number(f.slice(0, 4)), name: f, sql: readFileSync(join(dir, f), 'utf8') }));
}

/**
 * Open a DB file (or ':memory:'), set WAL + foreign keys, and apply pending migrations,
 * each inside one transaction. Refuses to start when the file is newer than the code.
 */
export function openDb(path: string, kind: DbKind, migrations: Migration[] = loadMigrations(kind)): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
  migrate(db, kind, migrations);
  return db;
}

/**
 * Open an existing DB file read-only, for checks and reports: no migrations, no journal-mode change, no writes.
 * Refuses a file whose schema is not the one the code knows (an older file needs openDb to migrate it first).
 */
export function openDbReadOnly(path: string, kind: DbKind, migrations: Migration[] = loadMigrations(kind)): Db {
  if (!existsSync(path)) throw new AppError('DB_MISSING', `${kind} DB ${path} does not exist`);
  const db = new DatabaseSync(path, { readOnly: true });
  const current = schemaVersion(db);
  const latest = migrations.at(-1)?.version ?? 0;
  if (current !== latest) {
    db.close();
    throw new AppError('DB_SCHEMA_MISMATCH', `${kind} DB ${path} is at schema ${current}, the code knows ${latest}`);
  }
  return db;
}

export function schemaVersion(db: Db): number {
  return Number((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
}

export function migrate(db: Db, kind: DbKind, migrations: Migration[]): number {
  const current = schemaVersion(db);
  const latest = migrations.at(-1)?.version ?? 0;
  if (current > latest) {
    db.close();
    throw new AppError('DB_NEWER_THAN_CODE', `${kind} DB is at schema ${current}, code knows up to ${latest}; refusing to start`);
  }
  for (const m of migrations) {
    if (m.version <= current) continue;
    tx(db, () => {
      db.exec(m.sql);
      db.exec(`PRAGMA user_version = ${m.version}`);
    });
  }
  return schemaVersion(db);
}

/** Run fn in one transaction (all multi-row changes go through here). */
export function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
