import { describe, expect, it } from 'vitest';
import { InboxRepo, openDb, type InboxRow } from '@alpha/db';
import { parseCommandText, webCommand, WebInbox } from '../src/inbox.ts';

describe('web inbox', () => {
  it('keeps what the desk sends the owner, buttons and image included, and pushes it', async () => {
    const repo = new InboxRepo(openDb(':memory:', 'trading'));
    const pushed: InboxRow[] = [];
    let now = 1_000;
    const inbox = new WebInbox(repo, { now: () => now }, (r) => pushed.push(r));
    await inbox.send({ html: '<b>Card</b>', severity: 'high', audience: 'owner', key: 'card:c1', image: new Uint8Array([1, 2, 3]), buttons: [{ label: 'Approve', data: 'a:c1:n' }] });
    now = 2_000;
    await inbox.send({ html: 'brief', severity: 'info', audience: 'owner_and_groups' });
    expect(pushed.map((r) => r.id)).toEqual([1, 2]);
    expect(repo.list(10).map((r) => [r.id, r.ts, r.hasImage, r.buttons.length])).toEqual([[2, 2_000, false, 0], [1, 1_000, true, 1]]);
    expect(repo.list(10, 2).map((r) => r.id)).toEqual([1]);
    expect([...repo.image(1)!]).toEqual([1, 2, 3]);
    expect(repo.answer(1, 3_000, 'Approved')).toBe(true);
    expect(repo.answer(1, 4_000, 'again')).toBe(false);
    expect(repo.get(1)).toMatchObject({ answeredAt: 3_000, answerHtml: 'Approved', key: 'card:c1' });
  });

  it('parses command text and builds the owner command', () => {
    expect(parseCommandText('/pnl 30d')).toEqual({ command: 'pnl', args: '30d' });
    expect(parseCommandText('  STATUS ')).toEqual({ command: 'status', args: '' });
    expect(parseCommandText('/remember never long\nnew coins')).toEqual({ command: 'remember', args: 'never long\nnew coins' });
    expect(parseCommandText('/')).toBeNull();
    expect(parseCommandText('hello? there')).toBeNull();
    expect(webCommand(7, 'pos', '', 5)).toEqual({ command: 'pos', args: '', userId: 7, chatId: 7, isGroup: false, messageId: 5 });
  });
});
