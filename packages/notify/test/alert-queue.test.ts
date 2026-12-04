import { describe, expect, it } from 'vitest';
import { ManualClock, type CommandReply, type InboundCommand, type Notifier, type OutboundMessage } from '@alpha/core';
import { AlertQueue, type Alert } from '../src/index.ts';

const MIN = 60_000;

class FakeNotifier implements Notifier {
  readonly sent: OutboundMessage[] = [];
  failing = false;
  constructor(readonly id = 'fake') {}
  async send(msg: OutboundMessage): Promise<void> {
    if (this.failing) throw new Error('down');
    this.sent.push(msg);
  }
  onCommand(_h: (c: InboundCommand) => Promise<CommandReply | null>): void {}
  async start(): Promise<void> {}
  async stop(): Promise<void> {}
}

function setup(opts: Partial<ConstructorParameters<typeof AlertQueue>[0]> = {}) {
  const clock = new ManualClock(Date.UTC(2026, 11, 4, 10, 0, 0));
  const n = new FakeNotifier();
  const q = new AlertQueue({ notifiers: [n], clock, ...opts });
  return { clock, n, q };
}

const alert = (severity: Alert['severity'], key?: string, html = `feed stale ${key ?? ''}`): Alert => ({ html, severity, key, audience: 'owner' });

describe('AlertQueue', () => {
  it('high: one per key per 15 min, then reports how many were held back', async () => {
    const { clock, n, q } = setup();
    expect((await q.push(alert('high', 'feed:BTC'))).sent).toBe(true);
    clock.advance(15 * MIN - 1);
    expect(await q.push(alert('high', 'feed:BTC'))).toEqual({ sent: false, reason: 'cooldown' });
    expect((await q.push(alert('high', 'feed:ETH'))).sent).toBe(true); // other keys are independent
    clock.advance(1);
    expect(await q.push(alert('high', 'feed:BTC'))).toMatchObject({ sent: true, suppressedSinceLast: 1 });
    expect(n.sent.map((m) => m.html)).toEqual(['feed stale feed:BTC', 'feed stale feed:ETH', 'feed stale feed:BTC\n<i>(1 similar suppressed)</i>']);
  });

  it('info: 60 min by default; cooldowns are configurable', async () => {
    const { clock, q } = setup();
    await q.push(alert('info', 'job'));
    clock.advance(59 * MIN);
    expect((await q.push(alert('info', 'job'))).sent).toBe(false);
    clock.advance(MIN);
    expect((await q.push(alert('info', 'job'))).sent).toBe(true);

    const c = setup({ cooldownMs: { high: 2 * MIN } });
    await c.q.push(alert('high', 'k'));
    c.clock.advance(2 * MIN);
    expect((await c.q.push(alert('high', 'k'))).sent).toBe(true);
  });

  it('urgent bypasses every cooldown, dedup and once-per-day', async () => {
    const { n, q } = setup();
    for (let i = 0; i < 3; i++) expect((await q.push(alert('urgent', 'unprotected:BTC'))).sent).toBe(true);
    await q.push({ ...alert('info', 'llm-cap:audit'), mode: 'once_per_day' });
    expect((await q.push({ ...alert('urgent', 'llm-cap:audit'), mode: 'once_per_day' })).sent).toBe(true);
    expect(n.sent).toHaveLength(5);
  });

  it('a key escalating to a higher severity goes out at once', async () => {
    const { q } = setup();
    await q.push(alert('info', 'recon'));
    expect((await q.push(alert('high', 'recon'))).sent).toBe(true);
    expect((await q.push(alert('high', 'recon'))).sent).toBe(false);
  });

  it('alerts without a key are deduped by their text within the window', async () => {
    const { q } = setup();
    expect((await q.push(alert('high', undefined, 'same'))).sent).toBe(true);
    expect((await q.push(alert('high', undefined, 'same'))).sent).toBe(false);
    expect((await q.push(alert('high', undefined, 'different'))).sent).toBe(true);
  });

  it('concurrent pushes of the same alert send once', async () => {
    const { n, q } = setup();
    await Promise.all([q.push(alert('high', 'k')), q.push(alert('high', 'k')), q.push(alert('high', 'k'))]);
    expect(n.sent).toHaveLength(1);
  });

  it('once_per_day: once per calendar day in the configured zone', async () => {
    const { clock, n, q } = setup(); // 10:00 UTC
    const cap = (): Alert => ({ ...alert('info', 'llm-cap:audit', 'LLM cap reached: audit'), mode: 'once_per_day' });
    expect((await q.push(cap())).sent).toBe(true);
    clock.set(Date.UTC(2026, 11, 4, 23, 59)); // > 60 min later, same UTC day
    expect(await q.push(cap())).toEqual({ sent: false, reason: 'once_per_day' });
    clock.set(Date.UTC(2026, 11, 5, 0, 0)); // next UTC day
    expect((await q.push(cap())).sent).toBe(true);
    expect(n.sent).toHaveLength(2);

    const vn = setup({ dayTimeZone: 'Asia/Ho_Chi_Minh' }); // 10:00 UTC = 17:00 ICT
    await vn.q.push(cap());
    vn.clock.set(Date.UTC(2026, 11, 4, 17, 0)); // 00:00 ICT next day
    expect((await vn.q.push(cap())).sent).toBe(true);
  });

  it('routes by severity to notifier ids; urgent can go everywhere', async () => {
    const clock = new ManualClock(0);
    const a = new FakeNotifier('a');
    const b = new FakeNotifier('b');
    const q = new AlertQueue({ notifiers: [a, b], clock, routes: { info: ['b'], high: ['a'] } });
    await q.push(alert('info', 'i'));
    await q.push(alert('high', 'h'));
    await q.push(alert('urgent', 'u'));
    expect(a.sent.map((m) => m.key)).toEqual(['h', 'u']);
    expect(b.sent.map((m) => m.key)).toEqual(['i', 'u']);
    expect(await new AlertQueue({ notifiers: [a], clock, routes: { info: [] } }).push(alert('info', 'x'))).toEqual({ sent: false, reason: 'no_route' });
  });

  it('a failed send does not start the cooldown', async () => {
    const { n, q } = setup();
    n.failing = true;
    expect(await q.push(alert('high', 'k'))).toEqual({ sent: false, reason: 'failed' });
    n.failing = false;
    expect((await q.push(alert('high', 'k'))).sent).toBe(true);
  });
});
