import { ManualClock, type InboundCommand } from '@alpha/core';
import type { SendOptions, Sleeper, TelegramApi, TgUpdate } from '../src/index.ts';

export const BOT = { id: 999, username: 'alpha_desk_bot' };

export interface SentMessage {
  kind: 'message' | 'photo';
  chatId: number;
  html: string;
  at: number;
  opts: SendOptions;
}

/** In-memory Bot API. `failNext` makes the next sends throw the given errors, in order. */
export class FakeApi implements TelegramApi {
  readonly sent: SentMessage[] = [];
  readonly attempts: Array<{ chatId: number; at: number }> = [];
  readonly answered: Array<{ id: string; text?: string }> = [];
  /** edits in order: which message, text or caption, the new HTML and the buttons left on it */
  readonly edits: Array<{ chatId: number; messageId: number; kind: 'text' | 'caption'; html: string; buttons: number }> = [];
  private readonly failures: unknown[] = [];
  private nextId = 1;

  constructor(private readonly clock: { now(): number }) {}

  failNext(...errors: unknown[]): void {
    this.failures.push(...errors);
  }
  async getMe() {
    return BOT;
  }
  async sendMessage(chatId: number, html: string, opts: SendOptions = {}) {
    return this.record({ kind: 'message', chatId, html, at: this.clock.now(), opts });
  }
  async sendPhoto(chatId: number, _png: Uint8Array, opts: SendOptions & { captionHtml?: string } = {}) {
    return this.record({ kind: 'photo', chatId, html: opts.captionHtml ?? '', at: this.clock.now(), opts });
  }
  async editMessageText(chatId: number, messageId: number, html: string, opts: Pick<SendOptions, 'buttons'> = {}) {
    this.edits.push({ chatId, messageId, kind: 'text', html, buttons: opts.buttons?.length ?? 0 });
  }
  async editMessageCaption(chatId: number, messageId: number, html: string, opts: Pick<SendOptions, 'buttons'> = {}) {
    this.edits.push({ chatId, messageId, kind: 'caption', html, buttons: opts.buttons?.length ?? 0 });
  }
  async answerCallbackQuery(id: string, text?: string) {
    this.answered.push({ id, text });
  }
  private record(m: SentMessage) {
    this.attempts.push({ chatId: m.chatId, at: m.at });
    const err = this.failures.shift();
    if (err) throw err;
    this.sent.push(m);
    return { messageId: this.nextId++ };
  }
}

const flush = (): Promise<void> => new Promise((r) => setImmediate(r));

/** Discrete-event virtual time: sleeps resolve in due order and move a ManualClock; no real waiting. */
export class VirtualTime implements Sleeper {
  readonly clock: ManualClock;
  private timers: Array<{ due: number; seq: number; resolve: () => void }> = [];
  private seq = 0;

  constructor(start = Date.UTC(2026, 11, 4, 0, 0, 0)) {
    this.clock = new ManualClock(start);
  }

  sleep(ms: number): Promise<void> {
    return new Promise((resolve) => this.timers.push({ due: this.clock.now() + Math.max(0, ms), seq: this.seq++, resolve }));
  }

  /** Run timers until `p` settles. */
  async run<T>(p: Promise<T>): Promise<T> {
    let done = false;
    p.then(
      () => (done = true),
      () => (done = true),
    );
    for (let guard = 0; guard < 100_000; guard++) {
      await flush();
      if (done) return p;
      if (this.timers.length === 0) throw new Error('virtual time: promise pending with no timers left');
      this.timers.sort((a, b) => a.due - b.due || a.seq - b.seq);
      const t = this.timers.shift()!;
      if (t.due > this.clock.now()) this.clock.set(t.due);
      t.resolve();
    }
    throw new Error('virtual time: too many steps');
  }
}

/** A raw update for a command as a user would type it. In groups the bot is mentioned unless `addressed` is false. */
export function commandUpdate(c: InboundCommand, opts: { addressed?: boolean; text?: string; replyToBot?: boolean } = {}): TgUpdate {
  const addressed = opts.addressed ?? true;
  const text = opts.text ?? `/${c.command}${c.isGroup && addressed && !opts.replyToBot ? `@${BOT.username}` : ''}${c.args ? ` ${c.args}` : ''}`;
  return {
    update_id: c.messageId,
    message: {
      message_id: c.messageId,
      chat: { id: c.chatId, type: c.isGroup ? 'supergroup' : 'private' },
      from: { id: c.userId },
      text,
      ...(opts.replyToBot ? { reply_to_message: { message_id: 1, from: { id: BOT.id, is_bot: true } } } : {}),
    },
  };
}

export const cmd = (command: string, userId: number, chatId: number, isGroup: boolean, args = ''): InboundCommand => ({ command, args, userId, chatId, isGroup, messageId: 7 });
