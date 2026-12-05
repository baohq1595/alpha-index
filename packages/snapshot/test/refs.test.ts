import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { REF_HEX, refsFor } from '../src/index.ts';

const hex = (s: string, n: number) => createHash('sha256').update(s).digest('hex').slice(0, n);

describe('refsFor: short printed refs (render 7)', () => {
  it('prints a letter and 6 hex characters', () => {
    const l = 'L' + hex('a', 10);
    const e = 'E' + hex('b', 12);
    const m = refsFor([l, e]);
    expect(m.get(l)).toBe(l.slice(0, 1 + REF_HEX));
    expect(m.get(e)).toBe(e.slice(0, 1 + REF_HEX));
  });

  it('lengthens only the ids that clash, just enough to be unique', () => {
    const a = 'L0dc93b4c4c';
    const b = 'L0dc93b4d11';
    const c = 'L1234567890';
    const m = refsFor([a, b, c]);
    expect(m.get(a)).toBe('L0dc93b4c');
    expect(m.get(b)).toBe('L0dc93b4d');
    expect(m.get(c)).toBe('L123456');
  });

  it('does not depend on the order of the ids', () => {
    const ids = Array.from({ length: 50 }, (_, i) => 'E' + hex(String(i), 12));
    expect([...refsFor(ids)].sort()).toEqual([...refsFor([...ids].reverse())].sort());
  });

  it('leaves test ids and other ids as they are', () => {
    const m = refsFor(['L1', 'E7', 'trd_x']);
    expect([...m.values()]).toEqual(['E7', 'L1', 'trd_x']);
  });

  it('never gives two ids the same ref', () => {
    const ids = Array.from({ length: 5000 }, (_, i) => 'L' + hex(`x${i}`, 10));
    expect(new Set(refsFor(ids).values()).size).toBe(ids.length);
  });
});
