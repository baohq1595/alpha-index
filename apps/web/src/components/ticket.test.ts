import { describe, expect, it } from 'vitest';
import type { Level } from '../api/types';
import { emptyForm, errorWords, geometry, sideLevels, stopAtPct, targetAtR, ticketBody, type TicketForm } from './ticket';

const lv = (id: string, price: string): Level => ({ id, kind: 'swing_low', price, distPct: 0, tf: '1h', touches: 1 });
const LEVELS = [lv('L0000000001', '95'), lv('L0000000002', '98'), lv('L0000000003', '104'), lv('L0000000004', '110')];

describe('ticket arithmetic', () => {
  it('R:R per target from the live price, typed or level prices', () => {
    const f: TicketForm = { side: 'long', stop: { mode: 'level', levelId: 'L0000000002' }, targets: [{ mode: 'price', text: '104' }, { mode: 'level', levelId: 'L0000000004' }] };
    const g = geometry(f, 100, LEVELS);
    expect(g.problems).toEqual([]);
    expect(g.stopPct).toBeCloseTo(2, 9);
    expect(g.rr).toEqual([2, 5]);
  });

  it('says what is wrong instead of a number', () => {
    expect(geometry(emptyForm(), 100, LEVELS).problems).toEqual(['set a stop', 'set every target']);
    const short: TicketForm = { side: 'short', stop: { mode: 'price', text: '98' }, targets: [{ mode: 'price', text: '105' }] };
    expect(geometry(short, 100, LEVELS).problems).toEqual(['the stop must be above the price for a short', 'targets must be below the price for a short']);
    expect(geometry(short, null, LEVELS).problems[0]).toBe('no live price yet');
  });

  it('builds the body only when complete; commas are allowed', () => {
    expect(ticketBody('v:X', emptyForm())).toBeNull();
    expect(ticketBody('v:X', { ...emptyForm(), stop: { mode: 'price', text: '1' }, targets: [{ mode: 'price', text: '2' }], setup: 'breakout', because: '  range break  ' }))
      .toEqual({ instrument: 'v:X', side: 'long', stop: { price: '1' }, targets: [{ price: '2' }], setup: 'breakout', because: 'range break' });
    const f: TicketForm = { side: 'long', stop: { mode: 'price', text: '43,600.5' }, targets: [{ mode: 'level', levelId: 'L0000000003' }], fromSignal: 's1' };
    expect(ticketBody('v:X', f)).toEqual({ instrument: 'v:X', side: 'long', stop: { price: '43600.5' }, targets: [{ levelId: 'L0000000003' }], fromSignal: 's1' });
    expect(ticketBody('v:X', { ...f, stop: { mode: 'price', text: '1e5' } })).toBeNull();
  });

  it('quick stop and target helpers', () => {
    expect(stopAtPct('long', 100, 2)).toBeCloseTo(98, 9);
    expect(stopAtPct('short', 100, 2)).toBeCloseTo(102, 9);
    expect(targetAtR('long', 100, 98, 2)).toBeCloseTo(104, 9);
    expect(targetAtR('short', 100, 102, 3)).toBeCloseTo(94, 9);
  });

  it('levels on a side, nearest first', () => {
    expect(sideLevels(LEVELS, 100, true).map((l) => l.price)).toEqual(['98', '95']);
    expect(sideLevels(LEVELS, 100, false).map((l) => l.price)).toEqual(['104', '110']);
  });

  it('server errors in plain words', () => {
    expect(errorWords('BAD_GEOMETRY: the stop must be below the entry (entry 100)')).toBe('The stop must be below the entry (entry 100)');
    expect(errorWords('DRIFT: the price moved 0.31 R since your preview (max 0.25 R); check the ticket again')).toMatch(/^The price moved 0.31 R/);
  });
});
