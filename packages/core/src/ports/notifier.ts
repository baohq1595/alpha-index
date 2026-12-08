/** Read-only commands any allowed group may run; every other command is owner-only (F9). */
export const GROUP_COMMANDS = ['status', 'brief', 'scorecard'] as const;

export type Severity = 'urgent' | 'high' | 'info';

export interface OutboundMessage {
  /** HTML-formatted text, under the platform's length limit (the adapter splits if needed). */
  html: string;
  severity: Severity;
  /** Alert dedup key; urgent messages bypass every cooldown. */
  key?: string;
  /** Owner only (default) or also the allowed groups. */
  audience: 'owner' | 'owner_and_groups';
  image?: Uint8Array;
  buttons?: Array<{ label: string; data: string }>;
  /**
   * Thread this message under the earlier message sent with this `key` (the guardian's annotation replies to its rule
   * alert). An adapter that has no such message, or no threads, sends it as a plain message.
   */
  replyTo?: string;
}

export interface InboundCommand {
  command: string; // without the slash, e.g. 'status'
  args: string;
  userId: number;
  chatId: number;
  isGroup: boolean;
  messageId: number;
}

export interface CommandReply {
  html: string;
}

/** A change to a message already sent (open item 5): a card that got its answer. */
export interface MessageEdit {
  /** the message's new text (HTML), replacing the old; the message keeps its image */
  html: string;
}

export interface Notifier {
  readonly id: string;
  send(msg: OutboundMessage): Promise<void>;
  /**
   * Optional: replace the text of the message(s) sent with this `key` and remove their buttons (a plan card shows its
   * outcome and can no longer be tapped). A key this notifier never sent, or has forgotten (a restart), is a no-op.
   */
  editMessage?(key: string, edit: MessageEdit): Promise<void>;
  /** Register the command handler. The adapter enforces chat and user permissions before calling it. */
  onCommand(handler: (cmd: InboundCommand) => Promise<CommandReply | null>): void;
  start(): Promise<void>;
  stop(): Promise<void>;
}
