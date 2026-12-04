import type { Clock } from '@alpha/core';
import type { CommandHandler } from './command-router.ts';
import { escapeHtml, formatTime, zoneLabel } from './html.ts';

export interface StatusSnapshot {
  tradingState: string;
  mode: string;
  /** Account equity as a decimal string (or number) in the quote currency. */
  equity?: string | number;
  equityCurrency?: string;
  /** Open risk as a percent of equity. */
  heatPct?: number;
  openTrades: number;
  feeds: Array<{ venue: string; connected: boolean; staleFeeds: string[] }>;
  /** `lastOkAt` is UTC epoch ms. */
  jobs: Array<{ job: string; lastOkAt: number | null; lastError: string | null }>;
}

export interface StatusProvider {
  status(): Promise<StatusSnapshot>;
}

export interface StatusFormatOptions {
  /** TZ_DISPLAY, e.g. Asia/Ho_Chi_Minh. */
  tz: string;
  now: number;
  /** Stale feed names listed before "+N more". */
  maxStaleListed?: number;
  /** Characters of a job error shown. */
  maxErrorChars?: number;
}

const e = (v: unknown): string => escapeHtml(String(v));
const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Compact HTML for /status. Every value is escaped; times are shown in the display zone. */
export function formatStatus(s: StatusSnapshot, o: StatusFormatOptions): string {
  const maxStale = o.maxStaleListed ?? 5;
  const maxErr = o.maxErrorChars ?? 80;
  const lines: string[] = [];
  lines.push(`<b>${e(s.tradingState)}</b> · ${e(s.mode)}`);

  const head: string[] = [];
  if (s.equity !== undefined) head.push(`equity ${e(s.equity)}${s.equityCurrency ? ` ${e(s.equityCurrency)}` : ''}`);
  if (s.heatPct !== undefined && Number.isFinite(s.heatPct)) head.push(`heat ${e(s.heatPct.toFixed(1))}%`);
  head.push(`open ${e(s.openTrades)}`);
  lines.push(head.join(' · '));

  if (s.feeds.length > 0) {
    lines.push('<b>Feeds</b>');
    for (const f of s.feeds) {
      const status = !f.connected ? '<b>DOWN</b>' : f.staleFeeds.length > 0 ? 'stale' : 'ok';
      const listed = f.staleFeeds.slice(0, maxStale).map(e).join(', ');
      const more = f.staleFeeds.length > maxStale ? ` +${f.staleFeeds.length - maxStale} more` : '';
      lines.push(`${e(f.venue)}: ${status}${f.staleFeeds.length > 0 ? ` (${listed}${more})` : ''}`);
    }
  }

  if (s.jobs.length > 0) {
    lines.push('<b>Jobs</b>');
    for (const j of s.jobs) {
      const last = j.lastOkAt === null ? 'never ok' : `ok ${formatTime(j.lastOkAt, o.tz, !sameDay(j.lastOkAt, o.now, o.tz))}`;
      const err = j.lastError ? ` · <i>${e(clip(j.lastError, maxErr))}</i>` : '';
      lines.push(`${e(j.job)}: ${last}${err}`);
    }
  }

  lines.push(`<i>${e(formatTime(o.now, o.tz))} ${e(zoneLabel(o.now, o.tz))}</i>`);
  return lines.join('\n');
}

const sameDay = (a: number, b: number, tz: string): boolean => formatTime(a, tz).slice(0, 10) === formatTime(b, tz).slice(0, 10);

/** `/status` handler for a CommandRouter. */
export function statusCommand(provider: StatusProvider, o: { tz: string; clock: Clock }): CommandHandler {
  return async () => ({ html: formatStatus(await provider.status(), { tz: o.tz, now: o.clock.now() }) });
}
