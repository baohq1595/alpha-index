import { createHash } from 'node:crypto';
import type { Clock, Logger, MessageEdit, Notifier, OutboundMessage, Severity } from '@alpha/core';
import { dayKey } from './html.ts';

const MIN = 60_000;

/** Default cooldown per alert key (design: Observability, alert table). Urgent bypasses every cooldown. */
export const DEFAULT_COOLDOWN_MS: Record<Severity, number> = { urgent: 0, high: 15 * MIN, info: 60 * MIN };

const RANK: Record<Severity, number> = { info: 0, high: 1, urgent: 2 };

export interface Alert extends OutboundMessage {
  /**
   * `cooldown` (default): the same key is sent at most once per its severity's cooldown.
   * `once_per_day`: at most once per calendar day in `dayTimeZone` (e.g. "LLM cap reached").
   */
  mode?: 'cooldown' | 'once_per_day';
}

export type AlertOutcome =
  | { sent: true; notifiers: string[]; suppressedSinceLast: number }
  | { sent: false; reason: 'cooldown' | 'once_per_day' | 'no_route' | 'failed' };

export interface AlertQueueOptions {
  notifiers: Notifier[];
  clock: Clock;
  log?: Logger;
  cooldownMs?: Partial<Record<Severity, number>>;
  /** Notifier ids per severity; a severity without an entry goes to every notifier. */
  routes?: Partial<Record<Severity, string[]>>;
  /** Day boundary for `once_per_day`. Default UTC, matching the LLM budget day. */
  dayTimeZone?: string;
}

interface KeyState {
  lastSentAt: number;
  day: string;
  severity: Severity;
  suppressed: number;
}

/**
 * Sits in front of the notifiers: routes by severity, applies a cooldown per alert key, dedups repeats inside
 * the window (an alert without a key is keyed by its text), supports once-per-day alerts, and lets urgent
 * alerts through every gate. A key that escalates to a higher severity is sent at once.
 * All timing reads the injected clock.
 */
export class AlertQueue {
  private readonly state = new Map<string, KeyState>();
  private readonly cooldown: Record<Severity, number>;
  private readonly tz: string;

  constructor(private readonly o: AlertQueueOptions) {
    this.cooldown = { ...DEFAULT_COOLDOWN_MS, ...o.cooldownMs };
    this.tz = o.dayTimeZone ?? 'UTC';
  }

  async push(alert: Alert): Promise<AlertOutcome> {
    const now = this.o.clock.now();
    const today = dayKey(now, this.tz);
    const key = alert.key ?? `text:${createHash('sha256').update(alert.html).digest('hex').slice(0, 16)}`;
    this.prune(now, today);
    const prev = this.state.get(key);

    if (alert.severity !== 'urgent' && prev) {
      const escalated = RANK[alert.severity] > RANK[prev.severity];
      const blocked = alert.mode === 'once_per_day' ? prev.day === today : now - prev.lastSentAt < this.cooldown[alert.severity];
      if (blocked && !escalated) {
        prev.suppressed++;
        this.o.log?.debug({ key, severity: alert.severity, suppressed: prev.suppressed }, 'alert suppressed');
        return { sent: false, reason: alert.mode === 'once_per_day' ? 'once_per_day' : 'cooldown' };
      }
    }

    const ids = this.o.routes?.[alert.severity];
    const targets = ids ? this.o.notifiers.filter((n) => ids.includes(n.id)) : this.o.notifiers;
    if (targets.length === 0) {
      this.o.log?.warn({ key, severity: alert.severity }, 'alert has no notifier route');
      return { sent: false, reason: 'no_route' };
    }

    // reserve the key before awaiting, so concurrent pushes of the same alert dedup too
    const suppressedSinceLast = prev?.suppressed ?? 0;
    this.state.set(key, { lastSentAt: now, day: today, severity: alert.severity, suppressed: 0 });
    const html = suppressedSinceLast > 0 ? `${alert.html}\n<i>(${suppressedSinceLast} similar suppressed)</i>` : alert.html;
    const { mode: _mode, ...msg } = alert;
    const results = await Promise.allSettled(targets.map((n) => n.send({ ...msg, html })));
    const ok = targets.filter((_, i) => results[i]!.status === 'fulfilled').map((n) => n.id);
    results.forEach((r, i) => {
      if (r.status === 'rejected') this.o.log?.error({ err: r.reason, notifier: targets[i]!.id, key, severity: alert.severity }, 'alert send failed');
    });
    if (ok.length === 0) {
      // nothing went out: undo the reservation so the next attempt is not held back by a cooldown
      if (prev) this.state.set(key, prev);
      else this.state.delete(key);
      return { sent: false, reason: 'failed' };
    }
    return { sent: true, notifiers: ok, suppressedSinceLast };
  }

  /**
   * Edit a message already sent under `key` on every notifier that can (`editMessage`): a card that got its answer
   * (open item 5). No cooldown or route applies: an edit changes what was sent, it sends nothing new. Returns the ids
   * of the notifiers that took it; a failure is logged, never thrown.
   */
  async edit(key: string, edit: MessageEdit): Promise<string[]> {
    const targets = this.o.notifiers.filter((n) => typeof n.editMessage === 'function');
    const results = await Promise.allSettled(targets.map((n) => n.editMessage!(key, edit)));
    results.forEach((r, i) => {
      if (r.status === 'rejected') this.o.log?.error({ err: r.reason, notifier: targets[i]!.id, key }, 'alert edit failed');
    });
    return targets.filter((_, i) => results[i]!.status === 'fulfilled').map((n) => n.id);
  }

  /** Forget keys whose every window has passed. */
  private prune(now: number, today: string): void {
    const longest = Math.max(...Object.values(this.cooldown));
    for (const [k, s] of this.state) if (now - s.lastSentAt >= longest && s.day !== today) this.state.delete(k);
  }
}
