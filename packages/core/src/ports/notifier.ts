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

export interface Notifier {
  readonly id: string;
  send(msg: OutboundMessage): Promise<void>;
  /** Register the command handler. The adapter enforces chat and user permissions before calling it. */
  onCommand(handler: (cmd: InboundCommand) => Promise<CommandReply | null>): void;
  start(): Promise<void>;
  stop(): Promise<void>;
}
