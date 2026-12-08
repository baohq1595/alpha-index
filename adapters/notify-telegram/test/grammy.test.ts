// The grammy-backed Bot API client against a fake fetch: what goes over the wire for a chart card. No request leaves
// the process (Telegram is blocked on the work laptop, and tests never call the real API).
import { describe, expect, it } from 'vitest';
import { Bot } from 'grammy';
import { grammyApi, TelegramNotifier } from '../src/index.ts';
import { VirtualTime } from './helpers.ts';

const TOKEN = '123456:TEST-not-a-real-token';
const OWNER = 111;
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);

interface Seen { method: string; contentType: string; form?: FormData; json?: Record<string, unknown> }

/** A fetch that records each Bot API call and answers like Telegram would. */
function fakeTelegram() {
  const seen: Seen[] = [];
  let nextId = 100;
  const fetch = (async (url: string | URL, init?: { headers?: Record<string, string>; body?: unknown }) => {
    const method = String(url).split('/').at(-1)!;
    const contentType = init?.headers?.['content-type'] ?? '';
    const s: Seen = { method, contentType };
    if (contentType.startsWith('multipart/form-data')) {
      const chunks: Uint8Array[] = [];
      for await (const c of init!.body as AsyncIterable<Uint8Array>) chunks.push(c);
      s.form = await new Response(Buffer.concat(chunks), { headers: { 'content-type': contentType } }).formData();
    } else if (typeof init?.body === 'string') s.json = JSON.parse(init.body);
    seen.push(s);
    const result = method === 'getMe' ? { id: 999, is_bot: true, first_name: 'desk', username: 'alpha_desk_bot' } : { message_id: nextId++, date: 0, chat: { id: OWNER, type: 'private' } };
    return new Response(JSON.stringify({ ok: true, result }), { headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, seen };
}

function setup() {
  const tg = fakeTelegram();
  const api = grammyApi(new Bot(TOKEN, { client: { fetch: tg.fetch } }));
  const vt = new VirtualTime();
  const notifier = new TelegramNotifier({ api, ownerUserId: OWNER, clock: vt.clock, sleeper: vt });
  return { ...tg, api, vt, notifier };
}

const buttons = [{ label: 'Approve', data: 'a:pln_1:abc' }, { label: 'Reject', data: 'r:pln_1:abc' }];

describe('grammy Bot API client (fake fetch)', () => {
  it('sendPhoto uploads the PNG as multipart with the HTML caption and the buttons', async () => {
    const { api, seen } = setup();
    await api.sendPhoto(OWNER, PNG, { captionHtml: '<b>LONG BTCUSDT</b> · entry <code>100</code>', buttons });
    expect(seen).toHaveLength(1);
    const { method, contentType, form } = seen[0]!;
    expect(method).toBe('sendPhoto');
    expect(contentType).toMatch(/^multipart\/form-data; boundary=/);
    expect(form!.get('chat_id')).toBe(String(OWNER));
    expect(form!.get('caption')).toBe('<b>LONG BTCUSDT</b> · entry <code>100</code>');
    expect(form!.get('parse_mode')).toBe('HTML');
    expect(JSON.parse(String(form!.get('reply_markup')))).toEqual({ inline_keyboard: [[{ text: 'Approve', callback_data: 'a:pln_1:abc' }], [{ text: 'Reject', callback_data: 'r:pln_1:abc' }]] });
    // the photo field points at an attached file part holding the exact PNG bytes
    const ref = String(form!.get('photo'));
    expect(ref).toMatch(/^attach:\/\//);
    const file = form!.get(ref.slice('attach://'.length)) as File;
    expect(file.name).toBe('chart.png');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PNG);
  });

  it('a card within the caption limit is one photo carrying the card and its buttons', async () => {
    const { notifier, seen, vt } = setup();
    // 900 visible characters, but well over 1,024 characters of raw HTML: the limit counts parsed text
    const card = Array.from({ length: 100 }, () => '<b>abcd</b>&amp;fghi').join('');
    expect(card.length).toBeGreaterThan(1024);
    await vt.run(notifier.send({ html: card, severity: 'high', audience: 'owner', image: PNG, buttons }));
    expect(seen.map((s) => s.method)).toEqual(['sendPhoto']);
    expect(seen[0]!.form!.get('caption')).toBe(card);
    expect(seen[0]!.form!.get('reply_markup')).toContain('Approve');
  });

  it('a card over the caption limit: the photo first, then the card as text with the buttons', async () => {
    const { notifier, seen, vt } = setup();
    const card = `<b>LONG BTCUSDT</b>\n${'x'.repeat(1100)}`;
    await vt.run(notifier.send({ html: card, severity: 'high', audience: 'owner', image: PNG, buttons }));
    expect(seen.map((s) => s.method)).toEqual(['sendPhoto', 'sendMessage']);
    expect(seen[0]!.form!.get('caption')).toBeNull();
    expect(seen[0]!.form!.get('reply_markup')).toBeNull();
    expect(seen[1]!.json).toMatchObject({ chat_id: OWNER, text: card, parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: 'Approve' }], [{ text: 'Reject' }]] } });
  });

  it('editing a captioned card sends editMessageCaption with an empty keyboard (the buttons go)', async () => {
    const { notifier, seen, vt } = setup();
    await vt.run(notifier.send({ html: '<b>LONG BTCUSDT</b>', severity: 'high', audience: 'owner', key: 'card:pln_1', image: PNG, buttons }));
    await vt.run(notifier.editMessage('card:pln_1', { html: '<b>Approved</b>: executed\n<b>LONG BTCUSDT</b>' }));
    expect(seen.map((s) => s.method)).toEqual(['sendPhoto', 'editMessageCaption']);
    expect(seen[1]!.json).toEqual({ chat_id: OWNER, message_id: 100, caption: '<b>Approved</b>: executed\n<b>LONG BTCUSDT</b>', parse_mode: 'HTML', reply_markup: { inline_keyboard: [] } });
  });

  it('editing a text card sends editMessageText; "message is not modified" is not an error', async () => {
    const { notifier, seen, vt, api } = setup();
    await vt.run(notifier.send({ html: '<b>LONG BTCUSDT</b>', severity: 'high', audience: 'owner', key: 'card:pln_2', buttons }));
    await vt.run(notifier.editMessage('card:pln_2', { html: '<b>Rejected</b> by you' }));
    expect(seen.at(-1)).toMatchObject({ method: 'editMessageText', json: { chat_id: OWNER, message_id: 100, text: '<b>Rejected</b> by you', parse_mode: 'HTML', reply_markup: { inline_keyboard: [] } } });
    // the Bot API refuses an edit that changes nothing with 400 "message is not modified": treated as done
    const tg2 = fakeTelegram();
    const refusing = (async (url: string | URL, init?: { body?: unknown }) => String(url).endsWith('/editMessageText')
      ? new Response(JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: message is not modified: specified new message content and reply markup are exactly the same' }), { status: 400, headers: { 'content-type': 'application/json' } })
      : tg2.fetch(url, init as RequestInit)) as unknown as typeof globalThis.fetch;
    const api2 = grammyApi(new Bot(TOKEN, { client: { fetch: refusing } }));
    await expect(api2.editMessageText(OWNER, 5, 'same')).resolves.toBeUndefined();
    expect(api).toBeDefined();
  });
});
