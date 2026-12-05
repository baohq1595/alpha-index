import { describe, expect, it } from 'vitest';
import { labelEvent, type PathBar } from '../src/labels.ts';

// long, entry 100, first stop 90: 1 R = 10
const base = { side: 'long' as const, entry: 100, initialStop: 90, eventStop: 90, eventPrice: 100 };
const bars = (...hl: Array<[number, number]>): PathBar[] => hl.map(([high, low]) => ({ high, low }));

describe('labels@1', () => {
  it('INVALIDATED: the event-time stop is reached before +1 R', () => {
    const r = labelEvent({ ...base, exitPrice: 90, path: bars([105, 98], [101, 89.5]) });
    expect(r).toMatchObject({ label: 'INVALIDATED', stopFirst: true, reached1R: false, exitR: -1 });
  });

  it('a stop trailed in later is not the event-time stop: a small loss on a trailed stop is TIGHTEN', () => {
    // the event-time stop 90 is never reached; a trailed stop exits at 97, below the event R of 0
    const r = labelEvent({ ...base, exitPrice: 97, path: bars([108, 99], [104, 96.5]) });
    expect(r.label).toBe('TIGHTEN');
    expect(r.stopFirst).toBe(false);
  });

  it('TAKE_PARTIAL: +1 R from the event, then half of the best move given back', () => {
    // peak +1.6 R (116), then back to 107: gave back 0.9 R ≥ 0.8 R
    const r = labelEvent({ ...base, exitPrice: 107, path: bars([111, 101], [116, 110], [112, 107]) });
    expect(r).toMatchObject({ label: 'TAKE_PARTIAL', reached1R: true });
    expect(r.peakR).toBeCloseTo(1.6);
  });

  it('HOLD: +1 R and less than half given back', () => {
    const r = labelEvent({ ...base, exitPrice: 118, path: bars([111, 101], [120, 117]) });
    expect(r.label).toBe('HOLD');
  });

  it('within one bar the stop comes before the +1 R move', () => {
    const r = labelEvent({ ...base, exitPrice: 90, path: bars([112, 89]) });
    expect(r.label).toBe('INVALIDATED');
  });

  it('one wide bar never counts as both the +1 R move and its give-back', () => {
    // bar 0 reaches 112 and dips to 101 (the give-back check starts on the next bar); the exit 111 keeps most of it
    const r = labelEvent({ ...base, exitPrice: 111, path: bars([112, 101], [112, 110]) });
    expect(r.label).toBe('HOLD');
  });

  it('the exit price is the last point of the give-back', () => {
    const r = labelEvent({ ...base, exitPrice: 104, path: bars([112, 105]) });
    expect(r.label).toBe('TAKE_PARTIAL');
  });

  it('R is measured from the entry and moves from the event price; shorts mirror longs', () => {
    // short entry 100, stop 110, event at 95 (+0.5 R), event-time stop 102 (trailed)
    const r = labelEvent({ side: 'short', entry: 100, initialStop: 110, eventStop: 102, eventPrice: 95, exitPrice: 102, path: bars([97, 90], [102.5, 96]) });
    expect(r.eventR).toBeCloseTo(0.5);
    expect(r.exitR).toBeCloseTo(-0.2);
    expect(r.label).toBe('INVALIDATED');
  });

  it('a stop at the entry has no R', () => {
    expect(() => labelEvent({ ...base, initialStop: 100, exitPrice: 100, path: [] })).toThrow(/initial stop equals the entry/);
  });
});
