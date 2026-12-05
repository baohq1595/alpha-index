/** Telegram rejects messages over 4,096 characters. Raw HTML length is an upper bound of the parsed length. */
export const MESSAGE_LIMIT = 4096;
/** Telegram counts a caption's limit after entity parsing: tags do not count, an entity such as &lt; counts as one. */
export const CAPTION_LIMIT = 1024;

/** Length of HTML as Telegram counts it after parsing (UTF-16 code units of the text, tags removed, entities as one). */
export function visibleLength(html: string): number {
  return html.replace(/<[^>]*>/g, '').replace(/&#?[a-zA-Z0-9]+;/g, '_').length;
}

type Atom = { kind: 'open'; raw: string; name: string } | { kind: 'close'; raw: string; name: string } | { kind: 'text' | 'nl' | 'space'; raw: string };

const ATOM = /<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*)?>|&#?[a-zA-Z0-9]+;|\n| |[^<&\n ]+|[<&]/g;

function tokenize(html: string, maxText: number): Atom[] {
  const out: Atom[] = [];
  for (const m of html.matchAll(ATOM)) {
    const raw = m[0];
    if (raw === '\n') out.push({ kind: 'nl', raw });
    else if (raw === ' ') out.push({ kind: 'space', raw });
    else if (raw.length > 1 && raw.startsWith('<')) {
      const close = raw.startsWith('</');
      const name = /^<\/?([a-zA-Z][a-zA-Z0-9-]*)/.exec(raw)![1]!.toLowerCase();
      out.push({ kind: close ? 'close' : 'open', raw, name });
    } else if (raw.length > maxText) {
      // a single word longer than a chunk: cut it by code point
      const cps = Array.from(raw);
      for (let i = 0; i < cps.length; i += maxText) out.push({ kind: 'text', raw: cps.slice(i, i + maxText).join('') });
    } else out.push({ kind: 'text', raw });
  }
  return out;
}

type Tag = { name: string; raw: string };

function applyTag(stack: Tag[], a: Atom): Tag[] {
  if (a.kind === 'open') return [...stack, { name: a.name, raw: a.raw }];
  if (a.kind === 'close') {
    const i = stack.map((t) => t.name).lastIndexOf(a.name);
    return i < 0 ? stack : stack.slice(0, i);
  }
  return stack;
}

const closers = (stack: Tag[]): string => stack.map((t) => `</${t.name}>`).reverse().join('');
const openers = (stack: Tag[]): string => stack.map((t) => t.raw).join('');

/**
 * Split Telegram HTML into chunks of at most `limit` characters.
 * Prefers line boundaries, then spaces; never cuts inside a tag or an entity. Tags open at a cut are
 * closed at the end of the chunk and re-opened at the start of the next one.
 */
export function splitHtml(html: string, limit = MESSAGE_LIMIT): string[] {
  if (html.length <= limit) return [html];
  const atoms = tokenize(html, Math.max(1, Math.floor(limit / 4)));
  const chunks: string[] = [];

  // current chunk
  let prefix = '';
  let body: Atom[] = [];
  let stacks: Tag[][] = []; // stack after each body atom
  let startStack: Tag[] = [];
  let len = 0;

  const stackAt = (i: number): Tag[] => (i < 0 ? startStack : stacks[i]!);
  const emit = (end: number): void => {
    // emit body[0..end) and close the tags still open there
    const text = prefix + body.slice(0, end).map((a) => a.raw).join('') + closers(stackAt(end - 1));
    if (text.replace(/<[^>]*>/g, '').trim() !== '') chunks.push(text);
  };

  let i = 0;
  while (i < atoms.length) {
    let a = atoms[i]!;
    const before = stackAt(body.length - 1);
    // a close tag with nothing to close (malformed input, or tags dropped below) is not emitted
    if (a.kind === 'close') {
      const name = a.name;
      if (!before.some((t) => t.name === name)) a = { kind: 'text', raw: '' };
    }
    const after = applyTag(before, a);
    const fits = len + a.raw.length + closers(after).length <= limit;
    if (fits || (body.length === 0 && prefix === '')) {
      // an atom that cannot fit even in an empty chunk goes out oversized rather than looping
      body.push(a);
      stacks.push(after);
      len += a.raw.length;
      i++;
      continue;
    }
    if (body.length === 0) {
      // the re-opened tags leave no room: drop them so the chunk can make progress
      prefix = '';
      startStack = [];
      len = 0;
      continue;
    }
    // overflow: cut at the last newline, else the last space, else here
    let cut = -1;
    for (const kind of ['nl', 'space'] as const) {
      for (let j = body.length - 1; j > 0 && cut < 0; j--) if (body[j]!.kind === kind) cut = j;
      if (cut >= 0) break;
    }
    const end = cut > 0 ? cut : body.length;
    emit(end);
    const carried = cut > 0 ? body.slice(cut + 1) : []; // the separator itself is dropped
    // restart the chunk with the open tags re-opened, then replay the carried atoms
    startStack = stackAt(end - 1);
    prefix = openers(startStack);
    body = [];
    stacks = [];
    len = prefix.length;
    atoms.splice(i, 0, ...carried);
  }
  emit(body.length);
  return chunks;
}
