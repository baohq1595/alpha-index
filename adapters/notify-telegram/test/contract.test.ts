import type { Notifier } from '@alpha/core';
import { notifierContract } from '@alpha/contract-tests';
import { TelegramNotifier } from '../src/index.ts';
import { commandUpdate, FakeApi, VirtualTime } from './helpers.ts';

const OWNER = 111;
const GROUP = -100222;
const STRANGER = 333;

notifierContract('telegram (fake Bot API)', {
  ownerId: OWNER,
  groupId: GROUP,
  strangerId: STRANGER,
  make: async () => {
    const vt = new VirtualTime();
    const api = new FakeApi(vt.clock);
    const notifier = new TelegramNotifier({ api, ownerUserId: OWNER, allowedChatIds: [GROUP], clock: vt.clock, sleeper: vt });
    // sends and edits run on virtual time (the pacer spaces messages per chat)
    const paced: Notifier = {
      id: notifier.id,
      send: (m) => vt.run(notifier.send(m)),
      editMessage: (k, e) => vt.run(notifier.editMessage(k, e)),
      onCommand: (h) => notifier.onCommand(h),
      start: () => notifier.start(),
      stop: () => notifier.stop(),
    };
    return {
      notifier: paced,
      // the command goes in as a raw update, so parsing and the permission gate run too
      deliver: async (c) => {
        const before = api.sent.length;
        await vt.run(notifier.handleUpdate(commandUpdate(c)));
        const replies = api.sent.slice(before).filter((m) => m.chatId === c.chatId);
        return replies.length > 0 ? replies.map((m) => m.html).join('\n') : null;
      },
      sent: () => api.sent.map((m) => m.html),
      edited: () => api.edits.map((e) => ({ html: e.html, buttons: e.buttons })),
    };
  },
});
