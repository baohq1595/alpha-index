// The web inbox: a Notifier that keeps every message the desk sends the owner (alerts, cards with Approve / Reject,
// briefs, audits) and pushes it to open web desks as an `inbox` event. It sits next to Telegram in the alert queue,
// so the web shows the same messages, and it is the only one when Telegram is off (NOTIFIERS=) or blocked.
import type { Clock, CommandReply, InboundCommand, MessageEdit, Notifier, OutboundMessage } from '@alpha/core';
import type { InboxRepo, InboxRow } from '@alpha/db';

export class WebInbox implements Notifier {
  readonly id = 'web';

  constructor(private readonly repo: InboxRepo, private readonly clock: Clock, private readonly emit: (row: InboxRow) => void) {}

  async send(msg: OutboundMessage): Promise<void> {
    const row = this.repo.insert({
      ts: this.clock.now(), severity: msg.severity, key: msg.key, replyTo: msg.replyTo, audience: msg.audience,
      html: msg.html, image: msg.image, buttons: msg.buttons,
    });
    this.emit(row);
  }

  /**
   * A card got its outcome: the stored card takes the new HTML and is marked answered (its buttons stop working, it
   * leaves "Needs you"), and the changed row is pushed again as an `inbox` event, which the web merges by id.
   */
  async editMessage(key: string, edit: MessageEdit): Promise<void> {
    for (const row of this.repo.resolve(key, this.clock.now(), edit.html)) this.emit(row);
  }

  /** commands reach the web through POST /api/command, not through this notifier */
  onCommand(_handler: (cmd: InboundCommand) => Promise<CommandReply | null>): void {}
  async start(): Promise<void> {}
  async stop(): Promise<void> {}
}

/** the web owner as the command router sees them: a private chat with the owner's id */
export const webCommand = (ownerUserId: number, command: string, args: string, at: number): InboundCommand => ({
  command, args, userId: ownerUserId, chatId: ownerUserId, isGroup: false, messageId: at,
});

/** `/pnl 30d` → { command: 'pnl', args: '30d' }; null when it is not a command */
export function parseCommandText(text: string): { command: string; args: string } | null {
  const m = /^\/?([a-z][a-z0-9_]{0,31})(?:\s+([\s\S]*))?$/i.exec(text.trim());
  return m ? { command: m[1]!.toLowerCase(), args: (m[2] ?? '').trim() } : null;
}
