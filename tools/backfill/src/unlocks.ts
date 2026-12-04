// Token unlock import (WP-15, F4). Spike S6 (which provider, what it costs) is still open, so the design's fallback is
// what ships: a CSV the owner exports or writes by hand.
//   canonical,unlock_at,pct_supply,kind
//   ARB,2027-03-16,2.43,team
// canonical: the coin (ARB, not ARBUSDT; 1000PEPE is PEPE). unlock_at: ISO date or time (UTC) or epoch ms.
// pct_supply: percent of total supply, 0 < x <= 100. kind: team | investor | other (the risk engine blocks longs on
// team and investor unlocks only). The whole file is refused if any row is bad, so a typo never half-imports.
import type { UnlockKind } from '@alpha/db';

export interface UnlockRow { canonical: string; unlockAt: number; pctSupply: number; kind: UnlockKind; source: string }

const KINDS = new Set<UnlockKind>(['team', 'investor', 'other']);
const HEADER = ['canonical', 'unlock_at', 'pct_supply', 'kind'];

function parseTime(s: string): number | null {
  if (/^\d{12,14}$/.test(s)) return Number(s);
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  const t = Date.parse(s.length === 10 ? `${s}T00:00:00Z` : /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s}Z`);
  return Number.isFinite(t) ? t : null;
}

export function parseUnlocksCsv(text: string, source: string): { rows: UnlockRow[]; errors: string[] } {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const errors: string[] = [];
  const rows: UnlockRow[] = [];
  const head = (lines[0] ?? '').toLowerCase().split(',').map((c) => c.trim());
  if (HEADER.some((h, k) => head[k] !== h)) return { rows: [], errors: [`line 1: header must be ${HEADER.join(',')}`] };
  lines.slice(1).forEach((line, k) => {
    const no = k + 2;
    if (!line || line.startsWith('#')) return;
    const c = line.split(',').map((x) => x.trim());
    if (c.length !== 4) return void errors.push(`line ${no}: 4 columns expected, got ${c.length}`);
    const [coin, at, pct, kind] = c as [string, string, string, string];
    const canonical = coin.toUpperCase();
    const unlockAt = parseTime(at);
    const pctSupply = Number(pct);
    if (!/^[A-Z0-9]{1,20}$/.test(canonical) || /USDT$|USDC$/.test(canonical)) errors.push(`line ${no}: canonical "${coin}" should be the coin, e.g. ARB`);
    if (unlockAt === null) errors.push(`line ${no}: unlock_at "${at}" is not a date`);
    if (!(pctSupply > 0 && pctSupply <= 100)) errors.push(`line ${no}: pct_supply "${pct}" must be in (0, 100]`);
    if (!KINDS.has(kind.toLowerCase() as UnlockKind)) errors.push(`line ${no}: kind "${kind}" must be team, investor or other`);
    if (unlockAt !== null && pctSupply > 0 && pctSupply <= 100 && KINDS.has(kind.toLowerCase() as UnlockKind)) {
      rows.push({ canonical, unlockAt, pctSupply, kind: kind.toLowerCase() as UnlockKind, source });
    }
  });
  return errors.length ? { rows: [], errors } : { rows, errors };
}
