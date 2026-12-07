// The desk's messages are written for Telegram: HTML limited to b, i, u, s, code, pre and a (with \n for new lines).
// This keeps exactly that subset and escapes everything else, so a message can be shown with innerHTML safely.
const SIMPLE = new Set(['b', 'strong', 'i', 'em', 'u', 'ins', 's', 'strike', 'del', 'code', 'pre', 'blockquote', 'tg-spoiler']);
const SAFE_HREF = /^https?:\/\/[^\s"'<>]+$/i;
const ENTITY = /^&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/i;

const escText = (t: string): string => {
  let out = '';
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (c === '&') out += ENTITY.test(t.slice(i)) ? '&' : '&amp;';
    else if (c === '<') out += '&lt;';
    else if (c === '>') out += '&gt;';
    else if (c === '"') out += '&quot;';
    else out += c;
  }
  return out;
};

const unescAttr = (v: string) => v.replace(/&amp;/g, '&').replace(/&quot;/g, '"');

/** Telegram HTML → safe HTML: allowed tags kept (links open in a new tab), every other tag and attribute dropped */
export function telegramHtml(html: string): string {
  let out = '';
  let last = 0;
  const tag = /<(\/?)([a-z][a-z0-9-]*)((?:\s[^<>]*)?)>/gi;
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    out += escText(html.slice(last, m.index));
    last = m.index + m[0].length;
    const close = m[1] === '/';
    const name = m[2]!.toLowerCase();
    if (SIMPLE.has(name)) out += close ? `</${name === 'tg-spoiler' ? 'span' : name}>` : name === 'tg-spoiler' ? '<span class="tg-spoiler">' : `<${name}>`;
    else if (name === 'a') {
      if (close) out += '</a>';
      else {
        const href = /\shref\s*=\s*"([^"]*)"/i.exec(m[3] ?? '')?.[1];
        const url = href ? unescAttr(href) : '';
        out += SAFE_HREF.test(url) ? `<a href="${escText(url)}" target="_blank" rel="noopener noreferrer">` : '<a>';
      }
    }
    // anything else (script, img, on* attributes …) is dropped
  }
  return out + escText(html.slice(last));
}

/** Telegram HTML as plain text (for previews and titles) */
export function telegramText(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
}
