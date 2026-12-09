import { describe, expect, it } from 'vitest';
import { pausedHtml, SuspendWatch, type Pause } from '../src/suspend-watch.ts';

const MIN = 60_000;

function watch() {
  let now = Date.UTC(2026, 11, 8, 19, 0);
  const notes: Pause[] = [];
  const w = new SuspendWatch({ now: () => now, onResumed: (p) => notes.push(p) });
  const run = (ms: number) => { for (let t = 0; t < ms; t += 5_000) { now += 5_000; w.tick(); } };
  const sleep = (ms: number) => { now += ms; };
  return { w, notes, run, sleep, now: () => now };
}

describe('SuspendWatch', () => {
  it('a running process is never settling and sends no note', () => {
    const s = watch();
    s.run(30 * MIN);
    expect(s.w.settling(s.now())).toBe(false);
    expect(s.notes).toEqual([]);
  });

  it('a night of 2-second dark wakes keeps it settling and ends in one note covering the whole span', () => {
    const s = watch();
    s.run(MIN);
    const start = s.now();
    for (let k = 0; k < 30; k++) {
      s.sleep(15 * MIN);
      // a timer that runs before the watch's own tick already sees the pause
      expect(s.w.settling(s.now())).toBe(true);
      s.run(5_000);
      expect(s.w.settling(s.now())).toBe(true);
    }
    expect(s.notes).toEqual([]);
    s.run(4 * MIN);
    expect(s.w.settling(s.now())).toBe(true);
    s.run(2 * MIN);
    expect(s.w.settling(s.now())).toBe(false);
    expect(s.notes).toHaveLength(1);
    expect(s.notes[0]!.from).toBe(start);
    expect(s.notes[0]!.pausedMs).toBe(30 * (15 * MIN + 5_000)); // each gap includes one tick
  });

  it('a short pause holds briefs and alerts but sends no note', () => {
    const s = watch();
    s.run(MIN);
    s.sleep(3 * MIN);
    s.run(10 * MIN);
    expect(s.notes).toEqual([]);
  });

  it('startup is not a pause', () => {
    const s = watch();
    s.sleep(20 * MIN);
    s.w.begin();
    s.run(MIN);
    expect(s.w.settling(s.now())).toBe(false);
  });

  it('the note says what was not watched', () => {
    const p = { from: Date.UTC(2026, 11, 8, 19, 10), to: Date.UTC(2026, 11, 9, 2, 43), pausedMs: 453 * MIN };
    expect(pausedHtml(p, { tz: 'Asia/Ho_Chi_Minh', mode: 'paper' })).toBe(
      '<b>Desk was paused</b> 9 Dec, 02:10 → 9 Dec, 09:43 (7h 33m in all): the computer was asleep. Paper stops and targets were not checked in that time; they fire on the next fresh price. Data is caught up now.');
  });
});
