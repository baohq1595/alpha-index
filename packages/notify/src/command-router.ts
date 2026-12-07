import { AppError, type CommandReply, type InboundCommand, type Logger } from '@alpha/core';
import { escapeHtml } from './html.ts';

/** Commands anyone in an allowed group may run (design: Telegram bot, command table). */
export { GROUP_COMMANDS } from '@alpha/core';
import { GROUP_COMMANDS } from '@alpha/core';
/** State-changing or private commands: owner only, checked on the sender's user id. */
export const OWNER_COMMANDS = ['halt', 'resume', 'panic', 'pos', 'pnl', 'plan', 'audit', 'remember', 'memory', 'callback'] as const;

export type CommandHandler = (cmd: InboundCommand) => Promise<CommandReply | null>;

interface Route {
  handler: CommandHandler;
  groupOk: boolean;
  description: string;
}

export interface CommandRouterOptions {
  ownerUserId: number;
  log?: Logger;
  /** Commands allowed in groups. Default GROUP_COMMANDS. */
  groupCommands?: readonly string[];
}

/**
 * Maps a command name to its handler. The notifier adapter enforces chat and user permissions first;
 * the router is the second line: group-safe commands only in groups, every other command only from the owner.
 * Unknown commands get a help text listing what the caller may run.
 */
export class CommandRouter {
  private readonly routes = new Map<string, Route>();
  private readonly groupCommands: ReadonlySet<string>;

  constructor(private readonly o: CommandRouterOptions) {
    this.groupCommands = new Set(o.groupCommands ?? GROUP_COMMANDS);
  }

  /** Register a handler. Group access follows the group list; it cannot be widened per handler. */
  on(command: string, handler: CommandHandler, description = ''): this {
    const name = command.replace(/^\//, '').toLowerCase();
    this.routes.set(name, { handler, groupOk: this.groupCommands.has(name), description });
    return this;
  }

  /** Pass to `Notifier.onCommand`. */
  readonly handle = async (cmd: InboundCommand): Promise<CommandReply | null> => {
    const isOwner = cmd.userId === this.o.ownerUserId;
    const route = this.routes.get(cmd.command.toLowerCase());
    if (!route) return { html: this.help(cmd) };
    if (cmd.isGroup && !route.groupOk) return this.refuse(cmd, 'not allowed in groups');
    if (!route.groupOk && !isOwner) return this.refuse(cmd, 'owner only');
    try {
      return await route.handler(cmd);
    } catch (err) {
      this.o.log?.error({ err, command: cmd.command, messageId: cmd.messageId }, 'command failed');
      const code = err instanceof AppError ? ` (${escapeHtml(err.code)})` : '';
      return { html: `<b>/${escapeHtml(cmd.command)}</b> failed${code}.` };
    }
  };

  /** Commands the caller may run here, with their descriptions. */
  help(cmd: Pick<InboundCommand, 'isGroup' | 'userId'>): string {
    const isOwner = cmd.userId === this.o.ownerUserId;
    const lines = [...this.routes.entries()]
      .filter(([name, r]) => name !== 'callback' && (cmd.isGroup ? r.groupOk : isOwner || r.groupOk))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, r]) => `/${escapeHtml(name)}${r.description ? ` - ${escapeHtml(r.description)}` : ''}`);
    return ['<b>Commands</b>', ...lines].join('\n');
  }

  /** The owner's commands with their descriptions, for the web desk's command bar (button callbacks left out). */
  commands(): Array<{ name: string; description: string }> {
    return [...this.routes.entries()].filter(([name]) => name !== 'callback').map(([name, r]) => ({ name, description: r.description })).sort((a, b) => a.name.localeCompare(b.name));
  }

  private refuse(cmd: InboundCommand, reason: string): null {
    this.o.log?.warn({ command: cmd.command, userId: cmd.userId, chatId: cmd.chatId, isGroup: cmd.isGroup, reason }, 'command refused');
    return null;
  }
}
