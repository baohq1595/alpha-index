import type { Clock, Logger } from '@alpha/core';
import { RateLimitedError, type Sleeper } from './types.ts';

/** Bot API broadcast limits (core.telegram.org/bots/faq). */
export interface PacingLimits {
  /** Minimum gap between two messages to the same chat. */
  perChatGapMs: number;
  /** Messages per minute to one group or channel. */
  perGroupPerMinute: number;
  /** Messages per second across all chats. */
  globalPerSecond: number;
  /** How many 429s one message may absorb before it is given up. */
  maxRateLimitRetries: number;
}

export const DEFAULT_LIMITS: PacingLimits = { perChatGapMs: 1000, perGroupPerMinute: 20, globalPerSecond: 30, maxRateLimitRetries: 5 };

interface Task {
  run: () => Promise<unknown>;
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
  urgent: boolean;
  retries: number;
}

interface ChatQueue {
  tasks: Task[];
  draining: boolean;
  isGroup: boolean;
  lastSentAt: number;
  /** Set by a 429: nothing goes to this chat before this time. */
  blockedUntil: number;
  /** Send times within the last minute (groups only). */
  minuteWindow: number[];
}

/**
 * Per-chat FIFO send queues under Telegram's limits: ≤ 1 msg/s per chat, ≤ 20 msgs/min per group,
 * ≤ 30 msgs/s overall. A 429 blocks the chat for `retry_after` and the same message is retried.
 * Urgent tasks jump ahead of queued non-urgent ones in their chat.
 */
export class SendPacer {
  private readonly queues = new Map<number, ChatQueue>();
  private readonly globalWindow: number[] = [];
  private readonly limits: PacingLimits;

  constructor(
    private readonly clock: Clock,
    private readonly sleeper: Sleeper,
    limits: Partial<PacingLimits> = {},
    private readonly log?: Logger,
  ) {
    this.limits = { ...DEFAULT_LIMITS, ...limits };
  }

  enqueue<T>(chatId: number, run: () => Promise<T>, opts: { urgent?: boolean } = {}): Promise<T> {
    const q: ChatQueue = this.queues.get(chatId) ?? { tasks: [], draining: false, isGroup: chatId < 0, lastSentAt: -Infinity, blockedUntil: -Infinity, minuteWindow: [] };
    this.queues.set(chatId, q);
    const urgent = opts.urgent ?? false;
    const p = new Promise<T>((resolve, reject) => {
      const task: Task = { run, resolve: resolve as (v: unknown) => void, reject, urgent, retries: 0 };
      if (urgent) {
        // behind other urgent tasks, ahead of everything else (the head may be in flight, so never before index 1)
        let at = q.tasks.findIndex((t, i) => i > 0 && !t.urgent);
        if (at < 0) at = q.tasks.length;
        q.tasks.splice(at, 0, task);
      } else q.tasks.push(task);
    });
    if (!q.draining) void this.drain(chatId, q);
    return p;
  }

  /** Messages waiting (or in flight) for one chat. */
  pending(chatId: number): number {
    return this.queues.get(chatId)?.tasks.length ?? 0;
  }

  /** How long the next send to this chat must wait now; 0 when it may go. Records nothing. */
  private waitMs(q: ChatQueue): number {
    const now = this.clock.now();
    const L = this.limits;
    let wait = Math.max(0, q.lastSentAt + L.perChatGapMs - now, q.blockedUntil - now);
    prune(this.globalWindow, now - 1000);
    if (this.globalWindow.length >= L.globalPerSecond) wait = Math.max(wait, this.globalWindow[0]! + 1000 - now);
    if (q.isGroup) {
      prune(q.minuteWindow, now - 60_000);
      if (q.minuteWindow.length >= L.perGroupPerMinute) wait = Math.max(wait, q.minuteWindow[0]! + 60_000 - now);
    }
    return wait;
  }

  private async drain(chatId: number, q: ChatQueue): Promise<void> {
    q.draining = true;
    try {
      while (q.tasks.length > 0) {
        // check and record in one synchronous step, so concurrent chat queues share the global window safely
        for (let w = this.waitMs(q); w > 0; w = this.waitMs(q)) await this.sleeper.sleep(w);
        const now = this.clock.now();
        q.lastSentAt = now;
        this.globalWindow.push(now);
        if (q.isGroup) q.minuteWindow.push(now);
        const task = q.tasks[0]!;
        try {
          const v = await task.run();
          q.tasks.shift();
          task.resolve(v);
        } catch (e) {
          if (e instanceof RateLimitedError && task.retries < this.limits.maxRateLimitRetries) {
            task.retries++;
            q.blockedUntil = this.clock.now() + e.retryAfterSec * 1000;
            this.log?.warn({ chatId, retryAfterSec: e.retryAfterSec, method: e.method, attempt: task.retries }, 'notifier: 429, backing off');
            continue; // same task stays at the head
          }
          q.tasks.shift();
          task.reject(e);
        }
      }
    } finally {
      q.draining = false;
    }
  }
}

function prune(window: number[], olderThanOrAt: number): void {
  while (window.length > 0 && window[0]! <= olderThanOrAt) window.shift();
}
