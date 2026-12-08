import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
    expect(depthStats(book)).toEqual({ mid: '100', spreadBps: 20, depth1PctUsd: '1004.5', depth2PctUsd: '2979', depth1PctCapped: false, depth2PctCapped: false });
  });
  it('a band the book does not reach is capped when its value comes from the cut side; a cut deeper side does not cap', () => {
    // the asks end at 100.8: inside both bands. The bids reach 97, past both edges.
    const book: Book = {
      instrument: 'v1:X', ts: 0,
      bids: [lv('99.9', '1'), lv('99.5', '1'), lv('98.5', '1'), lv('97', '1')],
      asks: [lv('100.1', '50'), lv('100.8', '50')],
    };
    // 1% band: bids 199.4, asks 10,045 -> the bids (complete) set it: exact
    // 2% band: bids 297.9, asks 10,045 -> still the bids: exact, though the asks are cut
    expect(depthStats(book)).toMatchObject({ depth1PctUsd: '199.4', depth2PctUsd: '297.9', depth1PctCapped: false, depth2PctCapped: false });
    // thin asks that end inside the band: in the 1% band the bids are still thinner (exact); in the 2% band the cut
    // asks set the value, a lower bound
    const thin: Book = { ...book, asks: [lv('100.1', '1'), lv('100.8', '1')] };
    expect(depthStats(thin)).toMatchObject({ depth1PctUsd: '199.4', depth2PctUsd: '200.9', depth1PctCapped: false, depth2PctCapped: true });
  });

  it('BTC on 4 Dec: a 500-level book reached about 0.1% from mid, so depth_1pct = depth_2pct and both are capped', () => {
    // 500 levels a tick (0.1) apart from 92,000: the book ends 50 below and above mid (0.054%)
    const lvls = (from: number, step: number) => Array.from({ length: 500 }, (_, k) => lv((from + step * k).toFixed(1), '0.25'));
    const b500: Book = { instrument: 'v1:BTCUSDT', ts: 0, bids: lvls(91_999.9, -0.1), asks: lvls(92_000.1, 0.1) };
    const s500 = depthStats(b500)!;
    expect(s500.depth1PctUsd).toBe(s500.depth2PctUsd);
    expect([s500.depth1PctCapped, s500.depth2PctCapped]).toEqual([true, true]);
    // a book that reaches past 2% on both sides is exact in both bands
    const wide = (from: number, step: number) => [...lvls(from, step), lv((from + step * 25_000).toFixed(1), '1')];
    const deep: Book = { instrument: 'v1:BTCUSDT', ts: 0, bids: wide(91_999.9, -0.1), asks: wide(92_000.1, 0.1) };
    expect(depthStats(deep)).toMatchObject({ depth1PctCapped: false, depth2PctCapped: false });
  });

  it('a recorded BTCUSDT 1,000-level book (8 Dec 2026) reaches about 0.3% from mid: both bands stay capped, flagged', () => {
    const raw = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'btcusdt-depth-1000.json'), 'utf8')) as { bids: Array<[string, string]>; asks: Array<[string, string]> };
    const book = (n: number): Book => ({ instrument: 'binance-usdm:BTCUSDT', ts: 0, bids: raw.bids.slice(0, n).map(([p, q]) => lv(p, q)), asks: raw.asks.slice(0, n).map(([p, q]) => lv(p, q)) });
    const s1000 = depthStats(book(1000))!;
    const s500 = depthStats(book(500))!;
    // 1,000 levels hold more than 500 did, but neither book reaches 1%: the value is the whole side, a lower bound
    expect(D(s1000.depth1PctUsd).gt(D(s500.depth1PctUsd))).toBe(true);
    expect(s1000.depth1PctUsd).toBe(s1000.depth2PctUsd);
    expect([s1000.depth1PctCapped, s1000.depth2PctCapped, s500.depth1PctCapped, s500.depth2PctCapped]).toEqual([true, true, true, true]);
  });

  it('returns null for an empty side', () => {
    expect(depthStats({ instrument: 'v1:X', ts: 0, bids: [], asks: [lv('1', '1')] })).toBeNull();
  });
});
