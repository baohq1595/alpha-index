import { describe, expect, it } from 'vitest';
import { createLogger, type InboundCommand } from '@alpha/core';
import { decodeCallback, encodeCallback, parseUpdate, TelegramNotifier } from '../src/index.ts';
import { BOT, cmd, commandUpdate, FakeApi, VirtualTime } from './helpers.ts';

const OWNER = 111;
const GROUP = -100222;
const OTHER_GROUP = -100999;
const STRANGER = 333;
const WRITES = ['halt', 'resume', 'panic', 'pos', 'pnl', 'plan', 'audit', 'remember', 'memory'];

function setup() {
  const vt = new VirtualTime();
  const api = new FakeApi(vt.clock);
  const logs: string[] = [];
  const log = createLogger({ level: 'debug' }, { write: (s: string) => void logs.push(s) });
  const notifier = new TelegramNotifier({ api, ownerUserId: OWNER, allowedChatIds: [GROUP], clock: vt.clock, sleeper: vt, log });
  const seen: InboundCommand[] = [];
  notifier.onCommand(async (c) => {
    seen.push(c);
    return { html: `ok ${c.command}` };
  });
  const deliver = async (...args: Parameters<typeof commandUpdate>) => {
    const before = api.sent.length;
    await vt.run(notifier.handleUpdate(commandUpdate(...args)));
    return api.sent.slice(before);
  };
  return { vt, api, notifier, seen, deliver, logs };
}

describe('permission gate', () => {
  it('owner private chat: every command reaches the handler', async () => {
    const { seen, deliver } = setup();
    for (const w of [...WRITES, 'status']) expect(await deliver(cmd(w, OWNER, OWNER, false))).toHaveLength(1);
    expect(seen.map((c) => c.command)).toEqual([...WRITES, 'status']);
  });

  it('non-owner write commands are ignored in private chats', async () => {
    const { seen, deliver, logs } = setup();
    for (const w of WRITES) {
      expect(await deliver(cmd(w, STRANGER, STRANGER, false))).toEqual([]); // stranger's own chat
      expect(await deliver(cmd(w, STRANGER, OWNER, false))).toEqual([]); // sender id is checked, not the chat id
    }
    expect(seen).toEqual([]);
    expect(logs.filter((l) => l.includes('update dropped'))).toHaveLength(WRITES.length * 2);
  });

  it('non-owner write commands are ignored in groups, even when the bot is addressed', async () => {
    const { seen, deliver } = setup();
    for (const w of WRITES) {
      expect(await deliver(cmd(w, STRANGER, GROUP, true))).toEqual([]);
      expect(await deliver(cmd(w, STRANGER, GROUP, true), { replyToBot: true })).toEqual([]);
    }
    expect(seen).toEqual([]);
  });

  it('groups only serve read-only commands, so the owner writes from the private chat', async () => {
    const { seen, deliver } = setup();
    expect(await deliver(cmd('halt', OWNER, GROUP, true))).toEqual([]);
    expect(seen).toEqual([]);
  });

  it('groups: /status, /brief, /scorecard only when the bot is mentioned or replied to', async () => {
    const { seen, deliver } = setup();
    expect(await deliver(cmd('status', STRANGER, GROUP, true), { addressed: false })).toEqual([]);
    expect(await deliver(cmd('status', STRANGER, GROUP, true), { text: '/status@some_other_bot' })).toEqual([]);
    const [mention] = await deliver(cmd('brief', STRANGER, GROUP, true));
    const [reply] = await deliver(cmd('scorecard', STRANGER, GROUP, true), { replyToBot: true });
    const [inline] = await deliver(cmd('status', STRANGER, GROUP, true), { text: `/status @${BOT.username}` });
    expect([mention?.html, reply?.html, inline?.html]).toEqual(['ok brief', 'ok scorecard', 'ok status']);
    expect(mention!.opts.replyToMessageId).toBe(7); // replies thread to the asking message
    expect(seen.map((c) => c.command)).toEqual(['brief', 'scorecard', 'status']);
  });

  it('chats that are neither the owner nor allowed are dropped', async () => {
    const { seen, deliver } = setup();
    expect(await deliver(cmd('status', OWNER, OTHER_GROUP, true))).toEqual([]);
    expect(await deliver(cmd('status', STRANGER, STRANGER, false))).toEqual([]);
    expect(seen).toEqual([]);
  });

  it('button taps: only the owner, and the spinner is always answered', async () => {
    const { api, notifier, vt, seen } = setup();
    const tap = (userId: number, chatId: number, id: string) =>
      vt.run(notifier.handleUpdate({ update_id: 1, callback_query: { id, from: { id: userId }, data: 'approve:card1:n0nce', message: { message_id: 50, chat: { id: chatId, type: chatId < 0 ? 'supergroup' : 'private' } } } }));
    await tap(STRANGER, GROUP, 'q1');
    await tap(OWNER, OWNER, 'q2');
    expect(api.answered).toEqual([{ id: 'q1', text: 'Not allowed' }, { id: 'q2', text: undefined }]);
    expect(seen).toEqual([{ command: 'callback', args: 'approve:card1:n0nce', userId: OWNER, chatId: OWNER, isGroup: false, messageId: 50 }]);
  });

  it('parses /cmd@bot args and ignores plain text', () => {
    const p = parseUpdate(commandUpdate(cmd('plan', OWNER, OWNER, false, 'BTCUSDT')), BOT);
    expect(p?.cmd).toMatchObject({ command: 'plan', args: 'BTCUSDT' });
    expect(parseUpdate({ update_id: 1, message: { message_id: 1, chat: { id: OWNER, type: 'private' }, from: { id: OWNER }, text: 'hello' } }, BOT)).toBeNull();
  });
});

describe('send', () => {
  it('routes by audience and splits long HTML, buttons on the last part', async () => {
    const { api, notifier, vt } = setup();
    const long = Array.from({ length: 500 }, (_, i) => `<b>row</b> ${i}`).join('\n');
    await vt.run(notifier.send({ html: long, severity: 'high', audience: 'owner_and_groups', buttons: [{ label: 'Ack', data: encodeCallback('ack', 'c1', 'n1') }] }));
    const owner = api.sent.filter((m) => m.chatId === OWNER);
    const group = api.sent.filter((m) => m.chatId === GROUP);
    expect(owner.length).toBeGreaterThan(1);
    expect(group.length).toBe(owner.length);
    expect(owner.every((m) => m.html.length <= 4096)).toBe(true);
    expect(owner.map((m) => m.opts.buttons?.length ?? 0)).toEqual([...Array(owner.length - 1).fill(0), 1]);
  });

  it('sends an image with sendPhoto and the text as caption', async () => {
    const { api, notifier, vt } = setup();
    await vt.run(notifier.send({ html: 'chart', severity: 'info', audience: 'owner', image: new Uint8Array([137, 80, 78, 71]) }));
    expect(api.sent).toMatchObject([{ kind: 'photo', chatId: OWNER, html: 'chart' }]);
  });

  it('refuses callback_data over 64 bytes', async () => {
    const { notifier } = setup();
    await expect(notifier.send({ html: 'x', severity: 'info', audience: 'owner', buttons: [{ label: 'b', data: 'x'.repeat(65) }] })).rejects.toThrow(/64 bytes/);
    expect(() => encodeCallback('approve', 'c'.repeat(60), 'n')).toThrow();
    expect(decodeCallback(encodeCallback('approve', 'card1', 'abc'))).toEqual({ action: 'approve', cardId: 'card1', nonce: 'abc' });
  });
});
