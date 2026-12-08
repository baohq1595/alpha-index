import type { Clock, CommandReply, InboundCommand, Logger, MessageEdit, Notifier, OutboundMessage } from '@alpha/core';
import { SendPacer, type PacingLimits } from './pacer.ts';
import { CAPTION_LIMIT, MESSAGE_LIMIT, splitHtml, visibleLength } from './html-split.ts';
import { authorize, DEFAULT_GROUP_COMMANDS, parseUpdate, type BotIdentity, type PermissionPolicy } from './permissions.ts';
import { realSleeper, type Sleeper, type TelegramApi, type TgUpdate, type UpdateSource } from './types.ts';

/** Messages remembered per key for `replyTo` threads (the oldest are dropped). */
const SENT_KEYS_KEPT = 500;

/** Telegram's callback_data limit. */
export const CALLBACK_DATA_MAX_BYTES = 64;

export interface TelegramNotifierOptions {
  api: TelegramApi;
  /** Long-polling source; omit in tests that feed updates through `handleUpdate`. */
  updates?: UpdateSource;
  ownerUserId: number;
  allowedChatIds?: Iterable<number>;
  /** Read-only commands answered in groups. Default: status, brief, scorecard. */
  groupCommands?: Iterable<string>;
  clock: Clock;
  sleeper?: Sleeper;
  limits?: Partial<PacingLimits>;
  log?: Logger;
  id?: string;
}

type Handler = (cmd: InboundCommand) => Promise<CommandReply | null>;
/** a sent message an edit can change: a text message, or a photo whose caption holds the text */
interface Delivered { messageId: number; kind: 'text' | 'caption' }

/** Notifier over the Bot API: permission gate, HTML splitting, paced per-chat queues. */
export class TelegramNotifier implements Notifier {
  readonly id: string;
  private readonly api: TelegramApi;
  private readonly policy: PermissionPolicy;
  private readonly pacer: SendPacer;
  private readonly log: Logger | undefined;
  private handler: Handler | null = null;
  private me: BotIdentity | null = null;
  private started = false;
  /** alert key → chat → the first message id sent under it, for `replyTo` */
  private readonly sentByKey = new Map<string, Map<number, number>>();
  /** alert key → chat → the message that carries the text and buttons (the last part, or the captioned photo), for `editMessage` */
  private readonly editableByKey = new Map<string, Map<number, Delivered>>();

  constructor(private readonly o: TelegramNotifierOptions) {
    this.id = o.id ?? 'telegram';
    this.api = o.api;
    this.log = o.log;
    this.policy = {
      ownerUserId: o.ownerUserId,
      allowedChatIds: new Set(o.allowedChatIds ?? []),
      groupCommands: new Set(o.groupCommands ?? DEFAULT_GROUP_COMMANDS),
    };
    this.pacer = new SendPacer(o.clock, o.sleeper ?? realSleeper, o.limits, o.log);
  }

  onCommand(handler: Handler): void {
    this.handler = handler;
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.me = await this.api.getMe();
    await this.o.updates?.start((u) => this.handleUpdate(u));
    this.started = true;
    this.log?.info({ notifier: this.id, bot: this.me.username, groups: this.policy.allowedChatIds.size }, 'notifier: started');
  }

  async stop(): Promise<void> {
    if (!this.started) return;
    this.started = false;
    await this.o.updates?.stop();
  }

  /** Chats a message goes to: the owner's private chat, plus the allowed groups when the audience says so. */
  recipients(msg: Pick<OutboundMessage, 'audience'>): number[] {
    return msg.audience === 'owner_and_groups' ? [this.policy.ownerUserId, ...this.policy.allowedChatIds] : [this.policy.ownerUserId];
  }

  async send(msg: OutboundMessage): Promise<void> {
    validateButtons(msg.buttons);
    const thread = msg.replyTo ? this.sentByKey.get(msg.replyTo) : undefined;
    const results = await Promise.allSettled(this.recipients(msg).map(async (chatId) => {
      const d = await this.deliverTracked(chatId, msg, thread?.get(chatId));
      if (msg.key && d.first !== undefined) this.remember(msg.key, chatId, d.first);
      if (msg.key && d.last) this.rememberEditable(msg.key, chatId, d.last);
    }));
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    for (const f of failed) this.log?.error({ err: f.reason, severity: msg.severity, key: msg.key }, 'notifier: send failed');
    if (failed.length === results.length) throw failed[0]!.reason;
  }

  /**
   * Send one message to one chat: photo first when there is an image, then the HTML split into ≤ 4,096-char parts.
   * With an image, text within Telegram's 1,024-character caption limit (counted after parsing) is the photo's caption
   * and the buttons sit under the photo; longer text follows the photo as messages, buttons on the last one.
   */
  async deliver(chatId: number, msg: Pick<OutboundMessage, 'html' | 'image' | 'buttons' | 'severity'>, replyToMessageId?: number): Promise<number | undefined> {
    return (await this.deliverTracked(chatId, msg, replyToMessageId)).first;
  }

  /** `deliver`, also naming the message that carries the text's end and the buttons (what an edit changes). */
  private async deliverTracked(chatId: number, msg: Pick<OutboundMessage, 'html' | 'image' | 'buttons' | 'severity'>, replyToMessageId?: number): Promise<{ first?: number; last?: Delivered }> {
    const urgent = msg.severity === 'urgent';
    const buttons = msg.buttons?.length ? msg.buttons : undefined;
    let parts = msg.html.trim() === '' ? [] : splitHtml(msg.html, MESSAGE_LIMIT);
    let first: number | undefined;
    let photoId: number | undefined;
    if (msg.image) {
      const caption = parts.length === 1 && visibleLength(parts[0]!) <= CAPTION_LIMIT ? parts[0] : undefined;
      if (caption !== undefined) parts = [];
      const png = msg.image;
      const photo = await this.pacer.enqueue(chatId, () => this.api.sendPhoto(chatId, png, { captionHtml: caption, replyToMessageId, buttons: parts.length === 0 ? buttons : undefined }), { urgent });
      replyToMessageId = undefined;
      first = photo.messageId;
      photoId = photo.messageId;
    }
    // queue every part at once so they keep their order; buttons go on the last part
    const sent = await Promise.all(
      parts.map((html, i) =>
        this.pacer.enqueue(chatId, () => this.api.sendMessage(chatId, html, { replyToMessageId: i === 0 ? replyToMessageId : undefined, buttons: i === parts.length - 1 ? buttons : undefined }), { urgent }),
      ),
    );
    const lastText = sent.at(-1)?.messageId;
    const last: Delivered | undefined = lastText !== undefined ? { messageId: lastText, kind: 'text' } : photoId !== undefined ? { messageId: photoId, kind: 'caption' } : undefined;
    return { first: first ?? sent[0]?.messageId, ...(last ? { last } : {}) };
  }

  /**
   * Edit the message sent under `key` in each chat it went to: its text becomes `edit.html` and its buttons go. A
   * captioned photo gets a new caption (the image stays); a card sent as photo + text gets its text message edited.
   * Text over the limit (1,024 visible characters for a caption, 4,096 for a message) keeps its first part, so an
   * edit should put what matters first. An unknown key (never sent, or sent before a restart) does nothing.
   */
  async editMessage(key: string, edit: MessageEdit): Promise<void> {
    const targets = this.editableByKey.get(key);
    if (!targets?.size) {
      this.log?.debug({ key }, 'notifier: edit of an unknown key skipped');
      return;
    }
    const results = await Promise.allSettled([...targets].map(([chatId, m]) => {
      const limit = m.kind === 'caption' ? CAPTION_LIMIT : MESSAGE_LIMIT;
      const html = visibleLength(edit.html) <= limit ? edit.html : (splitHtml(edit.html, limit)[0] ?? '');
      return this.pacer.enqueue(chatId, () => (m.kind === 'caption' ? this.api.editMessageCaption(chatId, m.messageId, html) : this.api.editMessageText(chatId, m.messageId, html)));
    }));
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    for (const f of failed) this.log?.error({ err: f.reason, key }, 'notifier: edit failed');
    if (failed.length === results.length) throw failed[0]!.reason;
  }

  private rememberEditable(key: string, chatId: number, d: Delivered): void {
    const m = this.editableByKey.get(key) ?? new Map<number, Delivered>();
    m.set(chatId, d);
    this.editableByKey.delete(key);
    this.editableByKey.set(key, m);
    while (this.editableByKey.size > SENT_KEYS_KEPT) this.editableByKey.delete(this.editableByKey.keys().next().value!);
  }

  private remember(key: string, chatId: number, messageId: number): void {
    const m = this.sentByKey.get(key) ?? new Map<number, number>();
    if (!m.has(chatId)) m.set(chatId, messageId);
    this.sentByKey.delete(key);
    this.sentByKey.set(key, m);
    while (this.sentByKey.size > SENT_KEYS_KEPT) this.sentByKey.delete(this.sentByKey.keys().next().value!);
  }

  /** Entry point for every update from long polling (and from tests). Resolves after any reply is sent. */
  async handleUpdate(u: TgUpdate): Promise<void> {
    const me = this.me ?? (this.me = await this.api.getMe());
    const parsed = parseUpdate(u, me);
    if (!parsed) return;
    const { cmd } = parsed;
    const decision = authorize(parsed, this.policy);
    if (parsed.callbackQueryId) {
      // always clear the button spinner, even for a refused tap
      await this.api.answerCallbackQuery(parsed.callbackQueryId, decision.allow ? undefined : 'Not allowed').catch((err) => this.log?.warn({ err }, 'notifier: answerCallbackQuery failed'));
    }
    if (!decision.allow) {
      this.log?.warn({ update_id: u.update_id, command: cmd.command, userId: cmd.userId, chatId: cmd.chatId, isGroup: cmd.isGroup, reason: decision.reason }, 'notifier: update dropped');
      return;
    }
    if (!this.handler) {
      this.log?.warn({ command: cmd.command }, 'notifier: no command handler registered');
      return;
    }
    // state-changing commands are traced with the message id (design: /panic and /resume are logged)
    this.log?.info({ command: cmd.command, userId: cmd.userId, chatId: cmd.chatId, messageId: cmd.messageId }, 'notifier: command');
    let reply: CommandReply | null;
    try {
      reply = await this.handler(cmd);
    } catch (err) {
      this.log?.error({ err, command: cmd.command }, 'notifier: command handler failed');
      reply = { html: 'Command failed; see the server log.' };
    }
    if (reply && reply.html.trim() !== '') await this.deliver(cmd.chatId, { html: reply.html, severity: 'info' }, cmd.isGroup ? cmd.messageId : undefined);
  }
}

function validateButtons(buttons: OutboundMessage['buttons']): void {
  for (const b of buttons ?? []) {
    const n = Buffer.byteLength(b.data, 'utf8');
    if (n === 0 || n > CALLBACK_DATA_MAX_BYTES) throw new Error(`callback_data must be 1-${CALLBACK_DATA_MAX_BYTES} bytes, got ${n}`);
  }
}

/** callback_data for a card button: `<action>:<cardId>:<nonce>`, at most 64 bytes. */
export function encodeCallback(action: string, cardId: string, nonce: string): string {
  if ([action, cardId, nonce].some((s) => s.includes(':') || s === '')) throw new Error('callback parts must be non-empty and contain no ":"');
  const data = `${action}:${cardId}:${nonce}`;
  if (Buffer.byteLength(data, 'utf8') > CALLBACK_DATA_MAX_BYTES) throw new Error(`callback_data over ${CALLBACK_DATA_MAX_BYTES} bytes`);
  return data;
}

export function decodeCallback(data: string): { action: string; cardId: string; nonce: string } | null {
  const parts = data.split(':');
  if (parts.length !== 3 || parts.some((p) => p === '')) return null;
  const [action, cardId, nonce] = parts as [string, string, string];
  return { action, cardId, nonce };
}
