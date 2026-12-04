import { describe, expect, it } from 'vitest';
import { AppError, ManualClock, type InboundCommand } from '@alpha/core';
import { CommandRouter, escapeHtml, formatStatus, statusCommand, type StatusSnapshot } from '../src/index.ts';

const OWNER = 111;
const STRANGER = 333;
const GROUP = -100222;
const cmd = (command: string, userId: number, chatId: number, isGroup: boolean): InboundCommand => ({ command, args: '', userId, chatId, isGroup, messageId: 9 });

function router() {
  const ran: string[] = [];
  const r = new CommandRouter({ ownerUserId: OWNER });
  const h = (name: string) => async () => {
    ran.push(name);
    return { html: name };
  };
  r.on('status', h('status'), 'trading state & feeds').on('halt', h('halt'), 'stop new entries').on('panic', h('panic')).on('boom', async () => {
    throw new AppError('RISK_LOCKED', 'secret detail');
  });
  return { r, ran };
}

describe('CommandRouter (second line of permissions)', () => {
  it('owner-only commands refuse non-owners and groups, even if the adapter let them through', async () => {
    const { r, ran } = router();
    expect(await r.handle(cmd('halt', STRANGER, STRANGER, false))).toBeNull();
    expect(await r.handle(cmd('panic', STRANGER, GROUP, true))).toBeNull();
    expect(await r.handle(cmd('halt', OWNER, GROUP, true))).toBeNull();
    expect(await r.handle(cmd('halt', OWNER, OWNER, false))).toEqual({ html: 'halt' });
    expect(await r.handle(cmd('status', STRANGER, GROUP, true))).toEqual({ html: 'status' });
    expect(ran).toEqual(['halt', 'status']);
  });

  it('unknown commands get help for what the caller may run, escaped', async () => {
    const { r } = router();
    const owner = (await r.handle(cmd('nope', OWNER, OWNER, false)))!.html;
    expect(owner).toContain('/halt - stop new entries');
    expect(owner).toContain('/status - trading state &amp; feeds');
    const group = (await r.handle(cmd('nope', STRANGER, GROUP, true)))!.html;
    expect(group).toContain('/status');
    expect(group).not.toContain('/halt');
  });

  it('a failing handler answers with the error code only', async () => {
    const { r } = router();
    const reply = await r.handle(cmd('boom', OWNER, OWNER, false));
    expect(reply!.html).toBe('<b>/boom</b> failed (RISK_LOCKED).');
  });
});

describe('/status', () => {
  const now = Date.UTC(2026, 11, 4, 7, 5); // 14:05 in Asia/Ho_Chi_Minh
  const snap: StatusSnapshot = {
    tradingState: 'ACTIVE',
    mode: 'paper',
    equity: '10234.50',
    equityCurrency: 'USDT',
    heatPct: 2.345,
    openTrades: 3,
    feeds: [
      { venue: 'venue-a', connected: true, staleFeeds: [] },
      { venue: '<script>alert(1)</script>', connected: true, staleFeeds: ['BTC<USDT', 'A&B', 'C', 'D', 'E', 'F', 'G'] },
      { venue: 'venue-c', connected: false, staleFeeds: [] },
    ],
    jobs: [
      { job: 'candle-sync', lastOkAt: now - 60_000, lastError: null },
      { job: 'reconciler', lastOkAt: Date.UTC(2026, 11, 3, 1, 0), lastError: 'HTTP 503 <html>Service & "down"</html>' },
      { job: 'ledger', lastOkAt: null, lastError: null },
    ],
  };

  it('escapes every value', () => {
    const html = formatStatus(snap, { tz: 'Asia/Ho_Chi_Minh', now });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('BTC&lt;USDT, A&amp;B');
    expect(html).toContain('&lt;html&gt;Service &amp; &quot;down&quot;&lt;/html&gt;');
    // only our own tags remain
    const tags = new Set([...html.matchAll(/<\/?([a-z]+)[^>]*>/g)].map((m) => m[1]));
    expect([...tags].sort()).toEqual(['b', 'i']);
  });

  it('renders a compact summary in the display time zone', () => {
    const html = formatStatus(snap, { tz: 'Asia/Ho_Chi_Minh', now });
    expect(html.split('\n')).toEqual([
      '<b>ACTIVE</b> · paper',
      'equity 10234.50 USDT · heat 2.3% · open 3',
      '<b>Feeds</b>',
      'venue-a: ok',
      '&lt;script&gt;alert(1)&lt;/script&gt;: stale (BTC&lt;USDT, A&amp;B, C, D, E +2 more)',
      'venue-c: <b>DOWN</b>',
      '<b>Jobs</b>',
      'candle-sync: ok 14:04',
      'reconciler: ok 2026-12-03 08:00 · <i>HTTP 503 &lt;html&gt;Service &amp; &quot;down&quot;&lt;/html&gt;</i>',
      'ledger: never ok',
      '<i>2026-12-04 14:05 GMT+7</i>',
    ]);
  });

  it('statusCommand reads the provider and the clock', async () => {
    const clock = new ManualClock(now);
    const handler = statusCommand({ status: async () => ({ ...snap, feeds: [], jobs: [] }) }, { tz: 'UTC', clock });
    expect((await handler(cmd('status', OWNER, OWNER, false)))!.html).toBe('<b>ACTIVE</b> · paper\nequity 10234.50 USDT · heat 2.3% · open 3\n<i>2026-12-04 07:05 UTC</i>');
  });

  it('escapeHtml', () => {
    expect(escapeHtml(`<a href="x">&</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  });
});
