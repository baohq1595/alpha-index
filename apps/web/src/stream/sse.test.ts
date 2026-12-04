import { describe, expect, it } from 'vitest';
import { backoffDelay, connectSse, SseParser, type SseEvent, type StreamState } from './sse';

describe('SseParser', () => {
  it('parses frames split across chunks at any position', () => {
    const wire = 'event: hello\ndata: {"now":1}\n\n: ping\n\nevent: price\ndata: [{"instrument":"binance-usdm:BTCUSDT",\ndata: "price":"1.5","ts":2}]\n\n';
    const expected: SseEvent[] = [
      { event: 'hello', data: '{"now":1}' },
      { event: 'price', data: '[{"instrument":"binance-usdm:BTCUSDT",\n"price":"1.5","ts":2}]' },
    ];
    // every possible single split point, plus one-character-at-a-time
    for (let cut = 0; cut <= wire.length; cut++) {
      const p = new SseParser();
      expect([...p.feed(wire.slice(0, cut)), ...p.feed(wire.slice(cut))]).toEqual(expected);
    }
    const p = new SseParser();
    expect([...wire].flatMap((ch) => p.feed(ch))).toEqual(expected);
  });

  it('handles CRLF and CR line endings, including a CRLF split between chunks', () => {
    const p = new SseParser();
    const out = [...p.feed('event: status\r'), ...p.feed('\ndata: x\r\n\r'), ...p.feed('\ndata: y\r\r\n')];
    expect(out).toEqual([
      { event: 'status', data: 'x' },
      { event: 'message', data: 'y' },
    ]);
  });

  it('ignores comments and data-less frames but reports heartbeats', () => {
    const p = new SseParser();
    expect(p.feed(': ping\n\nevent: price\n\n')).toEqual([]);
    expect(p.takeHeartbeat()).toBe(true);
    expect(p.takeHeartbeat()).toBe(false);
    // the event name does not leak into the next frame
    expect(p.feed('data: 1\n\n')).toEqual([{ event: 'message', data: '1' }]);
  });
});

describe('backoffDelay', () => {
  it('grows exponentially with jitter inside [cap/2, cap] and stops at max', () => {
    const opts = { baseMs: 1000, maxMs: 8000 };
    expect(backoffDelay(0, opts, () => 0)).toBe(500);
    expect(backoffDelay(0, opts, () => 1)).toBe(1000);
    expect(backoffDelay(2, opts, () => 0.5)).toBe(3000);
    expect(backoffDelay(10, opts, () => 1)).toBe(8000);
  });
});

// --- reconnect loop, driven by a fake fetch and a fake sleep -------------------------

type Script = Array<{ kind: 'error' } | { kind: 'status'; status: number } | { kind: 'stream'; chunks: string[] }>;

function harness(script: Script) {
  const delays: number[] = [];
  const events: SseEvent[] = [];
  const states: StreamState[] = [];
  const authHeaders: Array<string | null> = [];
  let calls = 0;
  const enc = new TextEncoder();

  const fakeFetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    authHeaders.push(new Headers(init?.headers).get('authorization'));
    const step = script[calls++];
    if (!step) {
      handle.close(); // script exhausted: stop the loop
      throw new Error('closed');
    }
    if (step.kind === 'error') throw new TypeError('network down');
    if (step.kind === 'status') return new Response('{"code":"X","message":"x"}', { status: step.status });
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (const ch of step.chunks) c.enqueue(enc.encode(ch));
        c.close();
      },
    });
    return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  }) as typeof fetch;

  const handle = connectSse({
    url: '/stream',
    headers: () => ({ Authorization: 'Bearer t0k' }),
    onEvent: (e) => events.push(e),
    onState: (s) => states.push(s),
    backoff: { baseMs: 1000, maxMs: 60_000 },
    idleTimeoutMs: 0,
    random: () => 1, // no jitter: delay = cap
    fetch: fakeFetch,
    sleep: async (ms) => {
      delays.push(ms);
    },
  });
  return { handle, delays, events, states, authHeaders, calls: () => calls };
}

describe('connectSse', () => {
  it('delivers events from a stream whose frames are split across network chunks', async () => {
    const h = harness([{ kind: 'stream', chunks: ['event: hel', 'lo\ndata: {"now"', ':5}\n', '\n: ping\n\nevent: status\ndata: {"venue":"binance-usdm","connected":true,"ts":6}\n\n'] }]);
    await h.handle.done;
    expect(h.events).toEqual([
      { event: 'hello', data: '{"now":5}' },
      { event: 'status', data: '{"venue":"binance-usdm","connected":true,"ts":6}' },
    ]);
    expect(h.authHeaders[0]).toBe('Bearer t0k');
  });

  it('reconnects with increasing delay after errors and stream ends', async () => {
    const h = harness([{ kind: 'error' }, { kind: 'status', status: 503 }, { kind: 'error' }, { kind: 'error' }]);
    await h.handle.done;
    expect(h.delays).toEqual([1000, 2000, 4000, 8000]);
    const reconnecting = h.states.filter((s) => s.status === 'reconnecting');
    expect(reconnecting.map((s) => s.status === 'reconnecting' && s.attempt)).toEqual([1, 2, 3, 4]);
    expect(h.states.at(-1)).toEqual({ status: 'closed' });
  });

  it('resets the backoff after a successful connect', async () => {
    const ok = { kind: 'stream' as const, chunks: ['data: 1\n\n'] };
    const h = harness([{ kind: 'error' }, { kind: 'error' }, ok, { kind: 'error' }, ok]);
    await h.handle.done;
    // fail, fail (growing), connect then end (reset -> base), fail (grows again), connect then end (reset)
    expect(h.delays).toEqual([1000, 2000, 1000, 2000, 1000]);
    expect(h.states.filter((s) => s.status === 'open')).toHaveLength(2);
    expect(h.events).toHaveLength(2);
  });

  it('stops on 401 without retrying', async () => {
    const h = harness([{ kind: 'status', status: 401 }, { kind: 'error' }]);
    await h.handle.done;
    expect(h.calls()).toBe(1);
    expect(h.delays).toEqual([]);
    expect(h.states.at(-1)).toEqual({ status: 'unauthorized' });
  });

  it('close() stops a pending backoff wait', async () => {
    const handle = connectSse({
      url: '/stream',
      headers: () => ({}),
      onEvent: () => {},
      idleTimeoutMs: 0,
      fetch: (async () => {
        throw new TypeError('down');
      }) as typeof fetch,
      backoff: { baseMs: 60_000, maxMs: 60_000 },
    });
    await new Promise((r) => setTimeout(r, 10));
    handle.close();
    await handle.done; // would hang for 60 s if the real sleep ignored the abort
  });
});
