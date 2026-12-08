import { describe, expect, it } from 'vitest';
import { TelegramNotifier } from '../src/index.ts';
import { FakeApi, VirtualTime } from './helpers.ts';

const OWNER = 111;
const GROUP = -100222;

function setup() {
  const vt = new VirtualTime();
  const api = new FakeApi(vt.clock);
  const notifier = new TelegramNotifier({ api, ownerUserId: OWNER, allowedChatIds: [GROUP], clock: vt.clock, sleeper: vt });
  return { vt, api, notifier };
}

describe('replyTo threads', () => {
  it('a message with replyTo threads under the message sent with that key, in each chat', async () => {
    const { vt, api, notifier } = setup();
    await vt.run(notifier.send({ html: 'rule alert', severity: 'high', key: 'guardian:e1', audience: 'owner_and_groups' }));
    const alertIds = new Map(api.sent.map((m, i) => [m.chatId, i + 1]));
    await vt.run(notifier.send({ html: 'annotation', severity: 'info', replyTo: 'guardian:e1', audience: 'owner_and_groups' }));
    const replies = api.sent.slice(2);
    expect(replies.map((m) => [m.chatId, m.opts.replyToMessageId])).toEqual([[OWNER, alertIds.get(OWNER)], [GROUP, alertIds.get(GROUP)]]);
  });

  it('an unknown key sends a plain message', async () => {
    const { vt, api, notifier } = setup();
    await vt.run(notifier.send({ html: 'annotation', severity: 'info', replyTo: 'never-sent', audience: 'owner' }));
    expect(api.sent).toHaveLength(1);
    expect(api.sent[0]!.opts.replyToMessageId).toBeUndefined();
  });

  it('a split message threads its first part only, and the key remembers the first message', async () => {
    const { vt, api, notifier } = setup();
    await vt.run(notifier.send({ html: 'x'.repeat(5000), severity: 'info', key: 'long', audience: 'owner' }));
    await vt.run(notifier.send({ html: 'reply', severity: 'info', replyTo: 'long', audience: 'owner' }));
    expect(api.sent.at(-1)!.opts.replyToMessageId).toBe(1);
  });
});

describe('editMessage (open item 5)', () => {
  const buttons = [{ label: 'Approve', data: 'a:c1:n' }, { label: 'Reject', data: 'r:c1:n' }];
  const PNG = new Uint8Array([1, 2, 3]);

  it('a card sent as photo + text (caption too long) is edited on its text message, the one with the buttons', async () => {
    const { vt, api, notifier } = setup();
    await vt.run(notifier.send({ html: `<b>card</b> ${'x'.repeat(1100)}`, severity: 'high', key: 'card:c1', audience: 'owner', image: PNG, buttons }));
    expect(api.sent.map((m) => m.kind)).toEqual(['photo', 'message']);
    await vt.run(notifier.editMessage('card:c1', { html: '<b>Expired</b>: not approved in time' }));
    expect(api.edits).toEqual([{ chatId: OWNER, messageId: 2, kind: 'text', html: '<b>Expired</b>: not approved in time', buttons: 0 }]);
  });

  it('a captioned card keeps its image; an edit over the caption limit keeps its first part', async () => {
    const { vt, api, notifier } = setup();
    await vt.run(notifier.send({ html: '<b>card</b>', severity: 'high', key: 'card:c1', audience: 'owner', image: PNG, buttons }));
    const long = `<b>Approved</b>: executed\n${'y'.repeat(1100)}`;
    await vt.run(notifier.editMessage('card:c1', { html: long }));
    expect(api.edits).toHaveLength(1);
    expect(api.edits[0]).toMatchObject({ messageId: 1, kind: 'caption', buttons: 0 });
    expect(api.edits[0]!.html.startsWith('<b>Approved</b>: executed')).toBe(true);
    expect(api.edits[0]!.html.length).toBeLessThanOrEqual(1024);
  });

  it('every chat the keyed message went to is edited; a failure in all of them throws', async () => {
    const { vt, api, notifier } = setup();
    await vt.run(notifier.send({ html: 'card', severity: 'high', key: 'k', audience: 'owner_and_groups', buttons }));
    await vt.run(notifier.editMessage('k', { html: 'done' }));
    expect(api.edits.map((e) => [e.chatId, e.messageId])).toEqual([[OWNER, 1], [GROUP, 2]]);
    api.editMessageText = async () => { throw new Error('gone'); };
    await expect(vt.run(notifier.editMessage('k', { html: 'again' }))).rejects.toThrow('gone');
  });
});
