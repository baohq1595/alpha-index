// Server-Sent Events over fetch streaming. EventSource cannot send an Authorization
// header, so the app reads /stream with fetch() and parses the frames itself.
// Pure module: no React, no globals beyond what is injected (fetch, sleep, random).

export interface SseEvent {
  event: string; // 'message' when the frame has no `event:` field
  data: string;
  id?: string;
}

/**
 * Incremental parser for the text/event-stream format (WHATWG HTML §9.2.6).
 * Feed it decoded text in arbitrary chunks; it returns the events completed so far.
 */
export class SseParser {
  private buf = '';
  private data: string[] = [];
  private eventName = '';
  private lastId: string | undefined;
  private sawComment = false;

  /** True once a comment line (e.g. the `: ping` heartbeat) has been seen since the last call. */
  takeHeartbeat(): boolean {
    const seen = this.sawComment;
    this.sawComment = false;
    return seen;
  }

  feed(chunk: string): SseEvent[] {
    this.buf += chunk;
    const out: SseEvent[] = [];
    let start = 0;
    for (let i = 0; i < this.buf.length; i++) {
      const ch = this.buf[i];
      if (ch !== '\n' && ch !== '\r') continue;
      // A lone '\r' at the end of the buffer may be the first half of '\r\n': wait for more.
      if (ch === '\r' && i === this.buf.length - 1) break;
      const line = this.buf.slice(start, i);
      if (ch === '\r' && this.buf[i + 1] === '\n') i++;
      start = i + 1;
      const ev = this.line(line);
      if (ev) out.push(ev);
    }
    this.buf = this.buf.slice(start);
    return out;
  }

  private line(line: string): SseEvent | null {
    if (line === '') return this.dispatch();
    if (line.startsWith(':')) {
      this.sawComment = true;
      return null;
    }
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    switch (field) {
      case 'data':
        this.data.push(value);
        break;
      case 'event':
        this.eventName = value;
        break;
      case 'id':
        if (!value.includes('\0')) this.lastId = value;
        break;
      default:
        break; // 'retry' and unknown fields are ignored; reconnect timing is ours
    }
    return null;
  }

  private dispatch(): SseEvent | null {
    const name = this.eventName || 'message';
    const hasData = this.data.length > 0;
    const data = this.data.join('\n');
    this.data = [];
    this.eventName = '';
    if (!hasData) return null;
    return this.lastId === undefined ? { event: name, data } : { event: name, data, id: this.lastId };
  }
}

export interface BackoffOptions {
  baseMs: number;
  maxMs: number;
}

export const DEFAULT_BACKOFF: BackoffOptions = { baseMs: 1_000, maxMs: 30_000 };

/**
 * Exponential backoff with jitter: the cap doubles per attempt (base * 2^attempt, up to maxMs)
 * and the delay is drawn from [cap/2, cap], so retries spread out but never collapse to zero.
 */
export function backoffDelay(attempt: number, opts: BackoffOptions = DEFAULT_BACKOFF, random: () => number = Math.random): number {
  const cap = Math.min(opts.maxMs, opts.baseMs * 2 ** Math.max(0, attempt));
  return Math.round(cap / 2 + random() * (cap / 2));
}

export type StreamState =
  | { status: 'connecting'; attempt: number }
  | { status: 'open' }
  | { status: 'reconnecting'; attempt: number; delayMs: number; error: string }
  | { status: 'unauthorized' }
  | { status: 'closed' };

export interface StreamOptions {
  url: string;
  /** Read on every (re)connect so a changed token is picked up. */
  headers: () => Record<string, string>;
  onEvent: (ev: SseEvent) => void;
  onState?: (s: StreamState) => void;
  backoff?: BackoffOptions;
  /** Abort and reconnect when no bytes arrive for this long. The server pings every 15 s. 0 disables. */
  idleTimeoutMs?: number;
  fetch?: typeof fetch;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  random?: () => number;
}

export interface StreamHandle {
  close(): void;
  /** Resolves when the loop has stopped (after close() or a 401). */
  done: Promise<void>;
}

const abortableSleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done);
  });

/**
 * Connect to an SSE endpoint with fetch and keep it connected: when the stream ends,
 * errors, returns a non-2xx status or goes idle, wait backoffDelay(attempt) and retry.
 * A successful connect (2xx with a body) resets the attempt counter. A 401 stops the loop.
 */
export function connectSse(opts: StreamOptions): StreamHandle {
  const doFetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const sleep = opts.sleep ?? abortableSleep;
  const random = opts.random ?? Math.random;
  const backoff = opts.backoff ?? DEFAULT_BACKOFF;
  const idleMs = opts.idleTimeoutMs ?? 45_000;
  const life = new AbortController();
  const setState = (s: StreamState) => opts.onState?.(s);

  async function runOnce(): Promise<'ended' | 'unauthorized'> {
    const conn = new AbortController();
    const onLifeAbort = () => conn.abort();
    life.signal.addEventListener('abort', onLifeAbort);
    let idle: ReturnType<typeof setTimeout> | undefined;
    const armIdle = () => {
      if (idleMs <= 0) return;
      clearTimeout(idle);
      idle = setTimeout(() => conn.abort(new Error(`no data for ${idleMs} ms`)), idleMs);
    };
    try {
      armIdle();
      const res = await doFetch(opts.url, {
        headers: { Accept: 'text/event-stream', ...opts.headers() },
        cache: 'no-store',
        signal: conn.signal,
      });
      if (res.status === 401) return 'unauthorized';
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      attempt = 0; // connected: the next failure starts from the base delay again
      setState({ status: 'open' });
      const parser = new SseParser();
      const decoder = new TextDecoder();
      const reader = res.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          armIdle();
          for (const ev of parser.feed(decoder.decode(value, { stream: true }))) {
            try {
              opts.onEvent(ev);
            } catch (err) {
              console.error('sse handler failed', ev.event, err);
            }
          }
        }
      } finally {
        reader.releaseLock();
      }
      return 'ended';
    } finally {
      clearTimeout(idle);
      life.signal.removeEventListener('abort', onLifeAbort);
      conn.abort();
    }
  }

  let attempt = 0;
  const done = (async () => {
    while (!life.signal.aborted) {
      setState({ status: 'connecting', attempt });
      let error = 'stream ended';
      try {
        if ((await runOnce()) === 'unauthorized') {
          setState({ status: 'unauthorized' });
          return;
        }
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
      if (life.signal.aborted) break;
      const delayMs = backoffDelay(attempt, backoff, random);
      attempt++;
      setState({ status: 'reconnecting', attempt, delayMs, error });
      await sleep(delayMs, life.signal);
    }
    setState({ status: 'closed' });
  })();

  return { close: () => life.abort(), done };
}
