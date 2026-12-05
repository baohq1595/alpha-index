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
