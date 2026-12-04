import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MarketRepo, openDb } from '@alpha/db';
import { parseUnlocksCsv } from '../src/unlocks.ts';

const CSV = `canonical,unlock_at,pct_supply,kind
# comment lines and blanks are skipped
ARB,2027-03-16,2.43,team

arb,2027-03-16T12:00:00Z,1.1,Investor
OP,1800000000000,0.5,other`;

describe('unlock CSV import', () => {
  it('reads dates, epoch ms, case-insensitive kinds and coins', () => {
    const { rows, errors } = parseUnlocksCsv(CSV, 'manual');
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { canonical: 'ARB', unlockAt: Date.UTC(2027, 2, 16), pctSupply: 2.43, kind: 'team', source: 'manual' },
      { canonical: 'ARB', unlockAt: Date.UTC(2027, 2, 16, 12), pctSupply: 1.1, kind: 'investor', source: 'manual' },
      { canonical: 'OP', unlockAt: 1800000000000, pctSupply: 0.5, kind: 'other', source: 'manual' },
    ]);
  });

  it('refuses the whole file on any bad row, with line numbers', () => {
    const bad = `canonical,unlock_at,pct_supply,kind\nARB,2027-03-16,2.4,team\nARBUSDT,soon,150,vc`;
    const r = parseUnlocksCsv(bad, 'manual');
    expect(r.rows).toEqual([]);
    expect(r.errors).toEqual([
      'line 3: canonical "ARBUSDT" should be the coin, e.g. ARB',
      'line 3: unlock_at "soon" is not a date',
      'line 3: pct_supply "150" must be in (0, 100]',
      'line 3: kind "vc" must be team, investor or other',
    ]);
    expect(parseUnlocksCsv('coin,date\nARB,2027-01-01', 'm').errors[0]).toMatch(/header/);
  });

  it('stores rows once: re-importing adds nothing; reads by window and knows which coins have a schedule', () => {
    const dir = mkdtempSync(join(tmpdir(), 'alpha-unlocks-'));
    writeFileSync(join(dir, 'u.csv'), CSV);
    const repo = new MarketRepo(openDb(join(dir, 'market.db'), 'market'));
    const { rows } = parseUnlocksCsv(CSV, 'manual');
    expect(repo.insertUnlocks(rows, 1)).toBe(3);
    expect(repo.insertUnlocks(rows, 2)).toBe(0);
    expect(repo.unlocks('arb', Date.UTC(2027, 2, 1), Date.UTC(2027, 2, 31)).map((u) => [u.kind, u.pctSupply])).toEqual([['team', 2.43], ['investor', 1.1]]);
    expect(repo.unlocks('ARB', Date.UTC(2027, 2, 16), Date.UTC(2027, 2, 31)).map((u) => u.kind)).toEqual(['investor']); // (from, to]
    expect(repo.hasUnlockSchedule('ARB')).toBe(true);
    expect(repo.hasUnlockSchedule('BTC')).toBe(false);
    repo.db.close();
  });
});
