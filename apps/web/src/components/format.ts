export function age(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86_400)}d`;
}

const ict = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', second: '2-digit' });
export const ictClock = (t: number) => `${ict.format(t)} ICT`;

/**
 * A job chip's tone: red only while the latest run failed (the error is newer than the last success). An error the
 * job has since recovered from stays in the tooltip, not in the colour.
 */
export function jobTone(j: { lastOkAt: number | null; lastError: string | null; lastErrorAt?: number | null }): 'ok' | 'bad' | 'muted' {
  if (j.lastError && (j.lastOkAt === null || j.lastErrorAt == null || j.lastErrorAt > j.lastOkAt)) return 'bad';
  return j.lastOkAt === null ? 'muted' : 'ok';
}

/** The chip's tooltip: the error, and for a recovered job when it happened. */
export function jobTitle(j: { lastOkAt: number | null; lastError: string | null; lastErrorAt?: number | null }, now: number): string | undefined {
  if (!j.lastError) return undefined;
  if (jobTone(j) === 'bad') return j.lastError;
  return `recovered; last error ${age(now - (j.lastErrorAt ?? now))} ago: ${j.lastError}`;
}
