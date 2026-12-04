import { describe, expect, it } from 'vitest';
import { D, ManualClock, type InstrumentId } from '@alpha/core';
import { FreshnessTracker, maxAgeMs, type ReconnectInfo } from '../src/index.ts';
import { FakeVenue, id } from './fake-venue.ts';

const T0 = Date.UTC(2026, 0, 5, 10, 0, 0);
const BTC = id('BTCUSDT');

describe('FreshnessTracker', () => {
  it('max ages follow the design table', () => {
    expect([maxAgeMs('mark'), maxAgeMs('book'), maxAgeMs('funding'), maxAgeMs('oi')]).toEqual([5_000, 3_000, 600_000, 600_000]);
    expect(maxAgeMs('candles:1h')).toBe(3_600_000 + 60_000);
    expect(maxAgeMs('candles:1d')).toBe(86_400_000 + 60_000);
  });

  it('a tracked feed is stale until its first event, and times never move backwards', () => {
    const f = new FreshnessTracker();
    f.track(BTC, 'oi');
    expect(f.isStale(BTC, 'oi', T0)).toBe(true);
    expect(f.staleFeeds(T0)).toEqual([{ instrument: BTC, feed: 'oi', lastAt: null, ageMs: Infinity, maxAgeMs: 600_000 }]);
    f.record(BTC, 'oi', T0);
    f.record(BTC, 'oi', T0 - 1000);
    expect(f.lastAt(BTC, 'oi')).toBe(T0);
    expect(f.isStale(BTC, 'oi', T0 + 600_000)).toBe(false);
    expect(f.isStale(BTC, 'oi', T0 + 600_001)).toBe(true);
  });

  it('30 s network cut raises then clears stale flags; reconnect triggers a hook', async () => {
    const clock = new ManualClock(T0);
    const venue = new FakeVenue(clock);
    const f = new FreshnessTracker();
    const hooks: ReconnectInfo[] = [];
    f.onReconnect((info) => {
      hooks.push(info);
    });
    const changes: Array<{ raised: string[]; cleared: string[] }> = [];
    f.onChange((c) => changes.push({ raised: c.raised.map((s) => s.feed), cleared: c.cleared.map((s) => s.feed) }));
    venue.subscribe([{ kind: 'markPrice' }, { kind: 'depth', instrument: BTC }], (e) => f.ingest(e));
    f.record(BTC, 'funding', T0);
    f.record(BTC, 'oi', T0);

    const tick = () => {
      venue.emit({ kind: 'markPrice', instrument: BTC, price: D(100), ts: clock.now() });
      venue.emit({ kind: 'depth', book: { instrument: BTC, ts: clock.now(), bids: [[D(99), D(1)]], asks: [[D(101), D(1)]] } });
    };
    venue.emit({ kind: 'status', connected: true, reason: 'connected', ts: clock.now() });
    for (let s = 0; s < 10; s++) {
      tick();
      clock.advance(1000);
      expect(f.check(clock.now()).raised).toEqual([]);
    }

    // the network drops for 30 s: no events at all
    venue.emit({ kind: 'status', connected: false, reason: 'closed 1006', ts: clock.now() });
    const cutAt = clock.now();
    const raisedAt: Record<string, number> = {};
    for (let s = 0; s < 30; s++) {
      clock.advance(1000);
      for (const r of f.check(clock.now()).raised) raisedAt[r.feed] = clock.now() - cutAt;
    }
    expect(raisedAt).toEqual({ book: 3_000, mark: 5_000 }); // each raised once, as soon as it breached its max age
    expect(f.staleFeeds(clock.now()).map((s) => s.feed)).toEqual(['book', 'mark']); // funding and OI are still fresh
    expect(f.isStale(BTC, 'mark', clock.now())).toBe(true);
    expect(f.streamDown).toBe(true);
    expect(hooks).toEqual([]);

    // reconnect: the hook runs once, events resume, the flags clear
    venue.emit({ kind: 'status', connected: true, reason: 'connected', ts: clock.now() });
    expect(hooks).toEqual([{ reason: 'connected', ts: cutAt + 30_000, downSince: cutAt }]);
    tick();
    const c = f.check(clock.now());
    expect(c.raised).toEqual([]);
    expect(c.cleared.map((x) => x.feed).sort()).toEqual(['book', 'mark']);
    expect(f.staleFeeds(clock.now())).toEqual([]);
    expect(changes).toEqual([
      { raised: ['book'], cleared: [] },
      { raised: ['mark'], cleared: [] },
      { raised: [], cleared: ['book', 'mark'] },
    ]);
  });

  it('closed klines feed the candle freshness; forming ones do not', () => {
    const f = new FreshnessTracker();
    const candle = {
      instrument: BTC as InstrumentId, tf: '1h' as const, openTime: T0, closeTime: T0 + 3_599_999,
      open: D(1), high: D(1), low: D(1), close: D(1), volume: D(1), quoteVolume: D(1),
    };
    f.ingest({ kind: 'kline', candle, closed: false, ts: T0 + 1000 });
    expect(f.lastAt(BTC, 'candles:1h')).toBeNull();
    f.ingest({ kind: 'kline', candle, closed: true, ts: T0 + 3_600_000 });
    expect(f.lastAt(BTC, 'candles:1h')).toBe(T0 + 3_599_999);
  });

  it('a failing reconnect hook does not stop the others', () => {
    const f = new FreshnessTracker();
    let ran = 0;
    f.onReconnect(() => {
      throw new Error('x');
    });
    f.onReconnect(async () => {
      throw new Error('y');
    });
    f.onReconnect(() => {
      ran++;
    });
    f.ingest({ kind: 'status', connected: false, reason: 'cut', ts: 1 });
    f.ingest({ kind: 'status', connected: true, reason: 'back', ts: 2 });
    f.ingest({ kind: 'status', connected: true, reason: 'again', ts: 3 }); // no disconnect in between: no hook
    expect(ran).toBe(1);
  });
});
