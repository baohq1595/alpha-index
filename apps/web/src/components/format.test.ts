import { describe, expect, it } from 'vitest';
import { jobTitle, jobTone } from './format';

describe('job chips', () => {
  const now = 10_000_000;
  it('red only while the latest run failed', () => {
    expect(jobTone({ lastOkAt: 100, lastError: 'fetch failed', lastErrorAt: 200 })).toBe('bad');
    expect(jobTone({ lastOkAt: null, lastError: 'fetch failed', lastErrorAt: 200 })).toBe('bad');
    expect(jobTone({ lastOkAt: 300, lastError: 'fetch failed', lastErrorAt: 200 })).toBe('ok'); // recovered
    expect(jobTone({ lastOkAt: 300, lastError: 'fetch failed' })).toBe('bad'); // older server: no error time
    expect(jobTone({ lastOkAt: 300, lastError: null })).toBe('ok');
    expect(jobTone({ lastOkAt: null, lastError: null })).toBe('muted');
  });
  it('a recovered job keeps its last error in the tooltip', () => {
    expect(jobTitle({ lastOkAt: 100, lastError: 'fetch failed', lastErrorAt: 200 }, now)).toBe('fetch failed');
    expect(jobTitle({ lastOkAt: now, lastError: 'fetch failed', lastErrorAt: now - 90 * 60_000 }, now)).toMatch(/^recovered; last error .+ ago: fetch failed$/);
    expect(jobTitle({ lastOkAt: now, lastError: null }, now)).toBeUndefined();
  });
});
