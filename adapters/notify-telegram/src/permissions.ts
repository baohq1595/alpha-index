import type { InboundCommand } from '@alpha/core';
import type { TgUpdate } from './types.ts';

/** Read-only commands answered in allowed groups (design: Telegram bot, permissions). */
import { GROUP_COMMANDS } from '@alpha/core';
export const DEFAULT_GROUP_COMMANDS = GROUP_COMMANDS;

/** Button taps arrive as this pseudo-command with the callback_data as `args`. Owner only. */
export const CALLBACK_COMMAND = 'callback';

export interface ParsedUpdate {
  cmd: InboundCommand;
  /** In a group: the bot was named (`/status@bot`, an @mention) or the message replies to the bot. Always true in private chats. */
  addressed: boolean;
  /** The command names another bot (`/status@otherbot`). */
  forOtherBot: boolean;
  callbackQueryId?: string;
}

export interface BotIdentity {
  id: number;
  username: string;
}

/** Turn an update into a command, or null when it is not a command or a button tap. */
export function parseUpdate(u: TgUpdate, bot: BotIdentity): ParsedUpdate | null {
  if (u.callback_query) {
    const q = u.callback_query;
    const chat = q.message?.chat;
    if (!chat || q.data === undefined) return null;
    const isGroup = chat.type !== 'private';
    return {
      cmd: { command: CALLBACK_COMMAND, args: q.data, userId: q.from.id, chatId: chat.id, isGroup, messageId: q.message!.message_id },
      addressed: true, // a tap on the bot's own message
      forOtherBot: false,
      callbackQueryId: q.id,
    };
  }
  const m = u.message;
  const text = m?.text;
  if (!m || !m.from || !text || !text.startsWith('/')) return null;
  const match = /^\/([a-zA-Z0-9_]{1,32})(?:@([a-zA-Z0-9_]+))?(?:\s+([\s\S]*))?$/.exec(text);
  if (!match) return null;
  const [, name, target, rest] = match;
  const me = bot.username.toLowerCase();
  const isGroup = m.chat.type !== 'private';
  const forOtherBot = target !== undefined && target.toLowerCase() !== me;
  const mentioned = target?.toLowerCase() === me || new RegExp(`(^|\\s)@${escapeRe(bot.username)}\\b`, 'i').test(text);
  const repliedToBot = m.reply_to_message?.from?.id === bot.id;
  return {
    cmd: { command: name!.toLowerCase(), args: (rest ?? '').trim(), userId: m.from.id, chatId: m.chat.id, isGroup, messageId: m.message_id },
    addressed: !isGroup || mentioned || repliedToBot,
    forOtherBot,
  };
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface PermissionPolicy {
  ownerUserId: number;
  allowedChatIds: ReadonlySet<number>;
  groupCommands: ReadonlySet<string>;
}

export type Decision = { allow: true } | { allow: false; reason: string };

/**
 * The gate that runs before any handler.
 * - Only the owner's private chat and the allowed groups are served; everything else is dropped.
 * - In groups only the read-only commands are answered, and only when the bot is addressed.
 * - Every other command (writes, approvals, unknown) needs the owner's user id, checked on the sender,
 *   never on the chat, and is served only in the owner's private chat.
 */
export function authorize(p: ParsedUpdate, policy: PermissionPolicy): Decision {
  const { cmd } = p;
  if (p.forOtherBot) return { allow: false, reason: 'command for another bot' };
  const ownerPrivate = !cmd.isGroup && cmd.chatId === policy.ownerUserId;
  const allowedGroup = cmd.isGroup && policy.allowedChatIds.has(cmd.chatId);
  if (!ownerPrivate && !allowedGroup) return { allow: false, reason: 'chat not allowed' };
  if (cmd.isGroup) {
    if (cmd.command === CALLBACK_COMMAND) return cmd.userId === policy.ownerUserId ? { allow: true } : { allow: false, reason: 'button tap by non-owner' };
    if (!policy.groupCommands.has(cmd.command)) return { allow: false, reason: 'command not allowed in groups' };
    if (!p.addressed) return { allow: false, reason: 'bot not addressed' };
    return { allow: true };
  }
  // owner's private chat: the sender must still be the owner (user id, not chat id)
  if (cmd.userId !== policy.ownerUserId) return { allow: false, reason: 'sender is not the owner' };
  return { allow: true };
}
