import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { MESSAGE_LIMIT, splitHtml, visibleLength } from '../src/index.ts';

/** Tags balance and nest within the chunk (what Telegram's HTML parser requires). */
function balanced(html: string): boolean {
  const stack: string[] = [];
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)[^>]*>/g)) {
    if (m[1] === '') stack.push(m[2]!);
    else if (stack.pop() !== m[2]) return false;
  }
  return stack.length === 0;
}
/** No chunk cuts a tag or an entity in half. */
const noBrokenTokens = (html: string): boolean => !/<[^>]*$/.test(html) && !/&[#a-zA-Z0-9]*$/.test(html) && !/^[^<]*>/.test(html);
const stripTags = (html: string): string => html.replace(/<[^>]*>/g, '');

describe('splitHtml', () => {
  it('leaves a short message alone', () => {
    expect(splitHtml('<b>hi</b>\nthere')).toEqual(['<b>hi</b>\nthere']);
  });

  it('splits on line boundaries under the 4,096 limit', () => {
    const lines = Array.from({ length: 400 }, (_, i) => `line ${i} <b>bold</b> &amp; text`);
    const chunks = splitHtml(lines.join('\n'));
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(MESSAGE_LIMIT);
    // every chunk is whole lines, and nothing is lost
    expect(chunks.join('\n')).toBe(lines.join('\n'));
  });

  it('closes and re-opens a tag that spans a cut, keeping its attributes', () => {
    const body = Array.from({ length: 300 }, (_, i) => `row ${i} ${'x'.repeat(20)}`).join('\n');
    const chunks = splitHtml(`<a href="https://example.com/?a=1&amp;b=2"><pre>${body}</pre></a>`);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(MESSAGE_LIMIT);
      expect(c.startsWith('<a href="https://example.com/?a=1&amp;b=2"><pre>')).toBe(true);
      expect(c.endsWith('</pre></a>')).toBe(true);
      expect(balanced(c)).toBe(true);
    }
    expect(chunks.map(stripTags).join('\n')).toBe(body);
  });

  it('never cuts inside an entity, even in a line with no spaces', () => {
    const line = '&lt;'.repeat(3000);
    const chunks = splitHtml(line);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(MESSAGE_LIMIT);
      expect(noBrokenTokens(c)).toBe(true);
    }
    expect(chunks.join('')).toBe(line);
  });

  it('property: chunks fit, tags balance, tokens stay whole, text survives', () => {
    const word = fc.constantFrom('alpha', '&amp;', '&lt;x&gt;', 'BTCUSDT', '1.25%', '<b>bold</b>', '<i>it</i>', '<code>c</code>');
    const line = fc.array(word, { minLength: 0, maxLength: 12 }).map((ws) => ws.join(' '));
    const doc = fc.tuple(fc.array(line, { minLength: 1, maxLength: 80 }), fc.constantFrom('', 'b', 'i', 'pre'), fc.integer({ min: 40, max: 300 }));
    fc.assert(
      fc.property(doc, ([lines, wrap, limit]) => {
        const inner = lines.join('\n');
        const html = wrap ? `<${wrap}>${inner}</${wrap}>` : inner;
        const chunks = splitHtml(html, limit);
        for (const c of chunks) {
          expect(c.length).toBeLessThanOrEqual(limit);
          expect(balanced(c)).toBe(true);
          expect(noBrokenTokens(c)).toBe(true);
        }
        // only cut separators (newline or space) may be lost
        expect(stripTags(chunks.join('')).replace(/[\n ]/g, '')).toBe(stripTags(html).replace(/[\n ]/g, ''));
      }),
      { numRuns: 300 },
    );
  });
});

describe('visibleLength', () => {
  it('counts text as Telegram does after parsing: tags are free, an entity is one character', () => {
    expect(visibleLength('<b>LONG</b> <code>100</code>')).toBe(8);
    expect(visibleLength('a &lt; b &amp;&#39;')).toBe(8);
    expect(visibleLength('plain')).toBe(5);
  });
});
