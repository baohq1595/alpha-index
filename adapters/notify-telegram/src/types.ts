/**
 * The small slice of the Bot API the adapter uses. The grammy-backed implementation lives in grammy.ts;
 * tests inject a fake, so no network is touched outside the smoke script.
 */

/** Subset of a Bot API `Update`. Structurally compatible with grammy's `Update`. */
export interface TgUser {
  id: number;
  is_bot?: boolean;
  username?: string;
}
export interface TgChat {
  id: number;
  type: 'private' | 'group' | 'supergroup' | 'channel';
}
export interface TgEntity {
  type: string;
  offset: number;
  length: number;
}
export interface TgMessage {
  message_id: number;
  chat: TgChat;
  from?: TgUser;
  text?: string;
  caption?: string;
  entities?: TgEntity[];
  reply_to_message?: { message_id: number; from?: TgUser };
}
export interface TgCallbackQuery {
  id: string;
  from: TgUser;
  data?: string;
  message?: { message_id: number; chat: TgChat };
}
export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
}

export interface SendOptions {
  /** Inline keyboard: one row per call, `data` is the callback_data (≤ 64 bytes). */
  buttons?: Array<{ label: string; data: string }>;
  replyToMessageId?: number;
}

export interface TelegramApi {
  getMe(): Promise<{ id: number; username: string }>;
  sendMessage(chatId: number, html: string, opts?: SendOptions): Promise<{ messageId: number }>;
  sendPhoto(chatId: number, png: Uint8Array, opts?: SendOptions & { captionHtml?: string }): Promise<{ messageId: number }>;
  answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void>;
  /** Replace a text message's HTML; the inline keyboard becomes `buttons` (none: removed). */
  editMessageText(chatId: number, messageId: number, html: string, opts?: Pick<SendOptions, 'buttons'>): Promise<void>;
  /** Replace a photo's caption; the inline keyboard becomes `buttons` (none: removed). */
  editMessageCaption(chatId: number, messageId: number, captionHtml: string, opts?: Pick<SendOptions, 'buttons'>): Promise<void>;
}

/** Long-polling source of updates. `start` resolves once polling is running. */
export interface UpdateSource {
  start(onUpdate: (u: TgUpdate) => Promise<void>): Promise<void>;
  stop(): Promise<void>;
}

/** Thrown by a TelegramApi when the Bot API answers 429; the pacer waits `retryAfterSec` and retries. */
export class RateLimitedError extends Error {
  constructor(
    readonly retryAfterSec: number,
    readonly method: string,
  ) {
    super(`rate limited on ${method}: retry after ${retryAfterSec}s`);
    this.name = 'RateLimitedError';
  }
}

/** Injected wait, so pacing runs on virtual time in tests. */
export interface Sleeper {
  sleep(ms: number): Promise<void>;
}

export const realSleeper: Sleeper = { sleep: (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms))) };
