import { describe, expect, it } from 'vitest';
import { telegramHtml, telegramText } from './telegramHtml';

describe('telegram html', () => {
  it('keeps the subset Telegram allows, entities included', () => {
    expect(telegramHtml('<b>PnL</b> net <i>$1</i> &lt;x&gt; &amp; <code>a</code>\n<pre>x</pre>')).toBe('<b>PnL</b> net <i>$1</i> &lt;x&gt; &amp; <code>a</code>\n<pre>x</pre>');
  });

  it('drops every other tag and attribute and escapes stray characters', () => {
    expect(telegramHtml('<script>alert(1)</script><b onclick="x()">hi</b><img src=x onerror=y>')).toBe('alert(1)<b>hi</b>');
    expect(telegramHtml('1 < 2 & 3 > "2"')).toBe('1 &lt; 2 &amp; 3 &gt; &quot;2&quot;');
  });

  it('links only to http(s), opened in a new tab', () => {
    expect(telegramHtml('<a href="https://x.com/a?b=1&amp;c=2">x</a>')).toBe('<a href="https://x.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">x</a>');
    expect(telegramHtml('<a href="javascript:alert(1)">x</a>')).toBe('<a>x</a>');
  });

  it('plain text for previews', () => {
    expect(telegramText('<b>Card</b> BTC &lt; 1 &amp; 2')).toBe('Card BTC < 1 & 2');
  });
});
