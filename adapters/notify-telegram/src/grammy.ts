import { Bot, GrammyError, InputFile, type Context } from 'grammy';
import { registerSecrets, systemClock, type Clock, type Logger } from '@alpha/core';
import { TelegramNotifier } from './notifier.ts';
import type { PacingLimits } from './pacer.ts';
import { RateLimitedError, type SendOptions, type TelegramApi, type TgUpdate, type UpdateSource } from './types.ts';

const keyboard = (buttons: SendOptions['buttons']) =>
  buttons?.length ? { inline_keyboard: buttons.map((b) => [{ text: b.label, callback_data: b.data }]) } : undefined;

const replyTo = (id: number | undefined) => (id === undefined ? undefined : { message_id: id, allow_sending_without_reply: true });

/** Map a 429 to RateLimitedError so the pacer can back off; everything else passes through. */
async function call<T>(method: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof GrammyError && e.error_code === 429) throw new RateLimitedError(e.parameters.retry_after ?? 1, method);
    throw e;
  }
}

/** Telegram answers 400 "message is not modified" when an edit changes nothing: the message already shows it. */
function notModified(e: unknown): void {
  if (e instanceof GrammyError && e.error_code === 400 && /message is not modified/i.test(e.description)) return;
  throw e;
}

/** TelegramApi over `bot.api`. */
export function grammyApi(bot: Bot): TelegramApi {
  return {
    async getMe() {
      const me = await call('getMe', () => bot.api.getMe());
      return { id: me.id, username: me.username ?? '' };
    },
    async sendMessage(chatId, html, opts = {}) {
      const m = await call('sendMessage', () =>
        bot.api.sendMessage(chatId, html, {
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
          reply_markup: keyboard(opts.buttons),
          reply_parameters: replyTo(opts.replyToMessageId),
        }),
      );
      return { messageId: m.message_id };
    },
    async sendPhoto(chatId, png, opts = {}) {
      const m = await call('sendPhoto', () =>
        bot.api.sendPhoto(chatId, new InputFile(png, 'chart.png'), {
          caption: opts.captionHtml,
          parse_mode: opts.captionHtml === undefined ? undefined : 'HTML',
          reply_markup: keyboard(opts.buttons),
          reply_parameters: replyTo(opts.replyToMessageId),
        }),
      );
      return { messageId: m.message_id };
    },
    // an empty inline keyboard removes the buttons; "message is not modified" (the same text again) is not an error
    async editMessageText(chatId, messageId, html, opts = {}) {
      await call('editMessageText', () =>
        bot.api.editMessageText(chatId, messageId, html, {
          parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: keyboard(opts.buttons) ?? { inline_keyboard: [] },
        }),
      ).catch(notModified);
    },
    async editMessageCaption(chatId, messageId, captionHtml, opts = {}) {
      await call('editMessageCaption', () =>
        bot.api.editMessageCaption(chatId, messageId, { caption: captionHtml, parse_mode: 'HTML', reply_markup: keyboard(opts.buttons) ?? { inline_keyboard: [] } }),
      ).catch(notModified);
    },
    async answerCallbackQuery(id, text) {
      await call('answerCallbackQuery', () => bot.api.answerCallbackQuery(id, text === undefined ? undefined : { text }));
    },
  };
}

/** Long polling via `bot.start()` (getUpdates; no webhook). Updates are handled concurrently so a slow command never stalls polling. */
export function grammyPolling(bot: Bot, log?: Logger): UpdateSource {
  return {
    async start(onUpdate) {
      bot.use((ctx: Context) => {
        void onUpdate(ctx.update as TgUpdate).catch((err) => log?.error({ err, update_id: ctx.update.update_id }, 'notifier: update handler failed'));
      });
      bot.catch((err) => log?.error({ err: err.error }, 'notifier: polling middleware error'));
      await new Promise<void>((resolve, reject) => {
        bot
          .start({ allowed_updates: ['message', 'callback_query'], onStart: () => resolve() })
          .catch((err) => {
            log?.error({ err }, 'notifier: long polling stopped with an error');
            reject(err);
          });
      });
    },
    async stop() {
      await bot.stop();
    },
  };
}

export interface CreateTelegramNotifierOptions {
  /** TELEGRAM_BOT_TOKEN. Registered with the logger's scrubber; never logged or put in messages. */
  token: string;
  /** OWNER_TELEGRAM_USER_ID. */
  ownerUserId: number;
  /** TELEGRAM_ALLOWED_CHAT_IDS. */
  allowedChatIds?: number[];
  groupCommands?: string[];
  clock?: Clock;
  limits?: Partial<PacingLimits>;
  log?: Logger;
  /** the HTTP client grammy uses; tests pass a fake so nothing reaches the Bot API */
  fetch?: typeof globalThis.fetch;
}

/** Composition-root factory: a TelegramNotifier on grammy with long polling. */
export function createTelegramNotifier(o: CreateTelegramNotifierOptions): TelegramNotifier {
  registerSecrets([o.token]);
  const bot = new Bot(o.token, o.fetch ? { client: { fetch: o.fetch } } : undefined);
  return new TelegramNotifier({
    api: grammyApi(bot),
    updates: grammyPolling(bot, o.log),
    ownerUserId: o.ownerUserId,
    allowedChatIds: o.allowedChatIds,
    groupCommands: o.groupCommands,
    clock: o.clock ?? systemClock,
    limits: o.limits,
    log: o.log,
  });
}
