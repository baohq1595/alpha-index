import { describe, expect, it } from 'vitest';
import { D, type Book } from '@alpha/core';
import { depthStats } from '../src/depth.ts';

const lv = (p: string, q: string) => [D(p), D(q)] as const;

describe('depthStats', () => {
  it('spread in bps and the thinner side within 1% and 2% of mid', () => {
    const book: Book = {
      instrument: 'v1:X', ts: 0,
      bids: [lv('99.9', '10'), lv('99.5', '10'), lv('98.5', '10'), lv('97', '10')],
      asks: [lv('100.1', '5'), lv('100.8', '5'), lv('101.5', '50'), lv('103', '10')],
    };
    // mid 100, spread 0.2 -> 20 bps; 1% band [99, 101]: bids 999+995=1994, asks 500.5+504=1004.5 -> 1004.5
    // 2% band [98, 102]: bids 1994+985=2979, asks 1004.5+5075=6079.5 -> 2979
    expect(depthStats(book)).toEqual({ mid: '100', spreadBps: 20, depth1PctUsd: '1004.5', depth2PctUsd: '2979' });
  });
  it('returns null for an empty side', () => {
    expect(depthStats({ instrument: 'v1:X', ts: 0, bids: [], asks: [lv('1', '1')] })).toBeNull();
  });
});
