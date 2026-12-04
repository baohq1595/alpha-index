import { describe, expect, it } from 'vitest';
import type { InboundCommand, Notifier } from '@alpha/core';

export interface NotifierSuiteOptions {
  /** Build the adapter around a fake transport; `deliver` injects an inbound command, `sent` lists outbound texts. */
  make: () => Promise<{ notifier: Notifier; deliver: (c: InboundCommand) => Promise<string | null>; sent: () => string[] }>;
  ownerId: number;
  groupId: number;
  strangerId: number;
}

/** Shared Notifier suite: permissions are enforced by the adapter before the handler runs. */
export function notifierContract(name: string, o: NotifierSuiteOptions): void {
  describe(`Notifier contract: ${name}`, () => {
    const cmd = (command: string, userId: number, chatId: number, isGroup: boolean): InboundCommand =>
      ({ command, args: '', userId, chatId, isGroup, messageId: 1 });

    it('owner commands reach the handler; strangers are dropped', async () => {
      const { notifier, deliver } = await o.make();
      const seen: string[] = [];
      notifier.onCommand(async (c) => { seen.push(`${c.command}:${c.userId}`); return { html: 'ok' }; });
      expect(await deliver(cmd('status', o.ownerId, o.ownerId, false))).toBe('ok');
      expect(await deliver(cmd('status', o.strangerId, o.strangerId, false))).toBeNull();
      expect(seen).toEqual([`status:${o.ownerId}`]);
    });

    it('groups get read-only commands; write commands from non-owners are ignored', async () => {
      const { notifier, deliver } = await o.make();
      const seen: string[] = [];
      notifier.onCommand(async (c) => { seen.push(c.command); return { html: 'ok' }; });
      expect(await deliver(cmd('status', o.strangerId, o.groupId, true))).toBe('ok');
      expect(await deliver(cmd('halt', o.strangerId, o.groupId, true))).toBeNull();
      expect(await deliver(cmd('panic', o.strangerId, o.groupId, true))).toBeNull();
      expect(seen).toEqual(['status']);
    });

    it('send accepts an alert', async () => {
      const { notifier, sent } = await o.make();
      await notifier.send({ html: '<b>test</b>', severity: 'info', audience: 'owner' });
      expect(sent().join('\n')).toContain('test');
    });
  });
}
