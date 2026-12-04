import { describe, expect, it } from 'vitest';
import { Bot } from 'grammy';
import { grammyApi, RateLimitedError, SendPacer, TelegramNotifier } from '../src/index.ts';
import { FakeApi, VirtualTime } from './helpers.ts';

const OWNER = 111;
const GROUP = -100222;

const gaps = (ts: number[]): number[] => ts.slice(1).map((t, i) => t - ts[i]!);

function setup() {
  const vt = new VirtualTime();
  const api = new FakeApi(vt.clock);
  const notifier = new TelegramNotifier({ api, ownerUserId: OWNER, allowedChatIds: [GROUP], clock: vt.clock, sleeper: vt });
  return { vt, api, notifier };
}

describe('send pacing', () => {
  it('spaces 5 messages to one chat at least 1 s apart, in order', async () => {
    const { vt, api, notifier } = setup();
    const t0 = vt.clock.now();
    await vt.run(Promise.all([1, 2, 3, 4, 5].map((i) => notifier.send({ html: `m${i}`, severity: 'info', audience: 'owner' }))));
    expect(api.sent.map((m) => m.html)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
    expect(api.sent[0]!.at).toBe(t0); // the first one goes at once
    for (const g of gaps(api.sent.map((m) => m.at))) expect(g).toBeGreaterThanOrEqual(1000);
  });

  it('a 429 with retry_after holds the chat, retries the same message, then keeps 1 s spacing', async () => {
    const { vt, api, notifier } = setup();
    const t0 = vt.clock.now();
    // first attempt of m2 is refused with retry_after = 7 s
    const sends = [1, 2, 3].map((i) => notifier.send({ html: `m${i}`, severity: 'info', audience: 'owner' }));
    await vt.run(Promise.resolve()); // let m1 go
    api.failNext(new RateLimitedError(7, 'sendMessage'));
    await vt.run(Promise.all(sends));
    expect(api.sent.map((m) => m.html)).toEqual(['m1', 'm2', 'm3']);
    const [m1, m2, m3] = api.sent.map((m) => m.at) as [number, number, number];
    const refusedAt = api.attempts[1]!.at;
    expect(m1).toBe(t0);
    expect(refusedAt).toBe(t0 + 1000);
    expect(m2).toBeGreaterThanOrEqual(refusedAt + 7000);
    expect(m3).toBeGreaterThanOrEqual(m2 + 1000);
  });

  it('gives up after maxRateLimitRetries and rejects', async () => {
    const vt = new VirtualTime();
    const pacer = new SendPacer(vt.clock, vt, { maxRateLimitRetries: 2 });
    let calls = 0;
    const p = pacer.enqueue(OWNER, async () => {
      calls++;
      throw new RateLimitedError(1, 'sendMessage');
    });
    await expect(vt.run(p)).rejects.toBeInstanceOf(RateLimitedError);
    expect(calls).toBe(3);
  });

  it('caps a group at 20 messages per minute', async () => {
    const vt = new VirtualTime();
    const pacer = new SendPacer(vt.clock, vt);
    const at: number[] = [];
    await vt.run(Promise.all(Array.from({ length: 22 }, () => pacer.enqueue(GROUP, async () => at.push(vt.clock.now())))));
    expect(at[20]! - at[0]!).toBeGreaterThanOrEqual(60_000);
    for (const g of gaps(at)) expect(g).toBeGreaterThanOrEqual(1000);
  });

  it('caps all chats together at 30 messages per second', async () => {
    const vt = new VirtualTime();
    const pacer = new SendPacer(vt.clock, vt);
    const at: number[] = [];
    await vt.run(Promise.all(Array.from({ length: 35 }, (_, i) => pacer.enqueue(1000 + i, async () => at.push(vt.clock.now())))));
    expect(at.slice(0, 30).every((t) => t === at[0])).toBe(true);
    expect(at[30]! - at[0]!).toBeGreaterThanOrEqual(1000);
  });

  it('urgent messages jump ahead of queued non-urgent ones in the same chat', async () => {
    const vt = new VirtualTime();
    const pacer = new SendPacer(vt.clock, vt);
    const order: string[] = [];
    const run = (s: string) => async () => order.push(s);
    const ps = [pacer.enqueue(OWNER, run('a')), pacer.enqueue(OWNER, run('b')), pacer.enqueue(OWNER, run('c')), pacer.enqueue(OWNER, run('U1'), { urgent: true }), pacer.enqueue(OWNER, run('U2'), { urgent: true })];
    await vt.run(Promise.all(ps));
    expect(order).toEqual(['a', 'U1', 'U2', 'b', 'c']);
  });
});

describe('grammy transport (no network: an API transformer answers)', () => {
  function bot(answer: (method: string, payload: Record<string, unknown>) => unknown) {
    const b = new Bot('0:fake', { botInfo: { id: 999, is_bot: true, first_name: 'Desk', username: 'alpha_desk_bot' } as never });
    const calls: Array<{ method: string; payload: Record<string, unknown> }> = [];
    b.api.config.use(async (_prev, method, payload) => {
      calls.push({ method, payload: payload as Record<string, unknown> });
      return answer(method, payload as Record<string, unknown>) as never;
    });
    return { api: grammyApi(b), calls };
  }

  it('sends HTML with an inline keyboard and a reply reference', async () => {
    const { api, calls } = bot(() => ({ ok: true, result: { message_id: 42, date: 0, chat: { id: OWNER, type: 'private' } } }));
    const r = await api.sendMessage(OWNER, '<b>x</b>', { buttons: [{ label: 'Approve', data: 'a:c1:n1' }], replyToMessageId: 5 });
    expect(r.messageId).toBe(42);
    expect(calls[0]!.method).toBe('sendMessage');
    expect(calls[0]!.payload).toMatchObject({
      chat_id: OWNER,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: 'Approve', callback_data: 'a:c1:n1' }]] },
      reply_parameters: { message_id: 5 },
    });
  });

  it('maps a 429 to RateLimitedError with retry_after', async () => {
    const { api } = bot(() => ({ ok: false, error_code: 429, description: 'Too Many Requests: retry after 3', parameters: { retry_after: 3 } }));
    const err = await api.sendMessage(OWNER, 'x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RateLimitedError);
    expect((err as RateLimitedError).retryAfterSec).toBe(3);
  });
});
