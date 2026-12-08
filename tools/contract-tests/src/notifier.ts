import { describe, expect, it } from 'vitest';
import type { InboundCommand, Notifier } from '@alpha/core';

export interface NotifierSuiteOptions {
  /** Build the adapter around a fake transport; `deliver` injects an inbound command, `sent` lists outbound texts. */
  make: () => Promise<{
    notifier: Notifier; deliver: (c: InboundCommand) => Promise<string | null>; sent: () => string[];
    /** adapters with `editMessage`: the edits that reached the transport, with the buttons left on each message */
    edited?: () => Array<{ html: string; buttons: number }>;
  }>;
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

    it('editMessage (optional): the keyed message takes the new text and loses its buttons; an unknown key is a no-op', async () => {
      const { notifier, edited } = await o.make();
      if (!notifier.editMessage) return;
      if (!edited) throw new Error('an adapter with editMessage must report its edits to the contract suite');
      await notifier.send({ html: '<b>card</b>', severity: 'high', audience: 'owner', key: 'card:x', buttons: [{ label: 'Approve', data: 'a:x:n' }] });
      await notifier.editMessage('card:never-sent', { html: 'nothing' });
      expect(edited()).toEqual([]);
      await notifier.editMessage('card:x', { html: '<b>Approved</b>\n<b>card</b>' });
      expect(edited()).toEqual([{ html: '<b>Approved</b>\n<b>card</b>', buttons: 0 }]);
    });

    it('send accepts an alert', async () => {
      const { notifier, sent } = await o.make();
      await notifier.send({ html: '<b>test</b>', severity: 'info', audience: 'owner' });
      expect(sent().join('\n')).toContain('test');
    });
  });
}
