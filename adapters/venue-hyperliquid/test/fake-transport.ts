import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IRequestTransport, ISubscription } from '@nktkas/hyperliquid';
import { createLogger } from '@alpha/core';
import type { HlStreamTransport } from '../src/index.ts';

/** Public testnet responses recorded on 6 Dec 2026 (adapters/venue-hyperliquid/scripts/record.ts). */
export const fixture = <T = unknown>(name: string): T => JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', `${name}.json`), 'utf8')) as T;
/** the recording's clock: the time stamp of its clearinghouseState read */
export const RECORDED_AT = 1796564852625;
export const silent = createLogger({ level: 'silent' });

type Payload = { type: string; [k: string]: unknown };

/** Info requests answered from the fixtures, filtered by the request's window as the venue does. */
export function fixtureRequest(extra?: (p: Payload) => unknown): IRequestTransport & { calls: Payload[] } {
  const calls: Payload[] = [];
  return {
    isTestnet: false,
    calls,
    async request<T>(endpoint: string, payload: unknown): Promise<T> {
      const p = payload as Payload;
      calls.push(p);
      if (endpoint !== 'info') throw new Error(`fixture transport: no ${endpoint}`);
      const own = extra?.(p);
      if (own !== undefined) return own as T;
      switch (p.type) {
        case 'metaAndAssetCtxs': return fixture('metaAndAssetCtxs') as T;
        case 'l2Book': return (p.coin === 'BTC' ? fixture('l2Book-BTC') : null) as T;
        case 'candleSnapshot': {
          const r = p.req as { coin: string; interval: string; startTime: number; endTime: number };
          const rows = r.coin === 'BTC' && (r.interval === '1h' || r.interval === '1d') ? fixture<Array<{ t: number }>>(`candleSnapshot-BTC-${r.interval}`) : [];
          return rows.filter((x) => x.t >= r.startTime && x.t <= r.endTime) as T;
        }
        case 'fundingHistory': {
          const rows = p.coin === 'BTC' ? fixture<Array<{ time: number }>>('fundingHistory-BTC') : [];
          return rows.filter((x) => x.time >= (p.startTime as number) && x.time <= ((p.endTime as number | undefined) ?? Infinity)) as T;
        }
        default: throw new Error(`fixture transport: no ${p.type}`);
      }
    },
  };
}

/** A stream the test drives: `push(channel, data)` delivers to every listener of that channel. */
export function fakeStream(): HlStreamTransport & {
  subs: Payload[]; push(channel: string, data: unknown): void; status(connected: boolean): void; closed: boolean;
} {
  const listeners: Array<{ channel: string; payload: Payload; fn: (e: CustomEvent) => void; live: boolean }> = [];
  const statusFns: Array<(c: boolean, r: string) => void> = [];
  const s = {
    subs: [] as Payload[],
    closed: false,
    async subscribe<T>(channel: string, payload: unknown, listener: (e: CustomEvent<T>) => void): Promise<ISubscription> {
      const l = { channel, payload: payload as Payload, fn: listener as (e: CustomEvent) => void, live: true };
      listeners.push(l);
      s.subs.push(payload as Payload);
      return { unsubscribe: async () => { l.live = false; } };
    },
    push(channel: string, data: unknown) {
      for (const l of listeners) if (l.live && l.channel === channel) l.fn(new CustomEvent(channel, { detail: data }));
    },
    status(connected: boolean) { for (const f of statusFns) f(connected, connected ? 'open' : 'closed'); },
    onStatus(cb: (c: boolean, r: string) => void) { statusFns.push(cb); },
    close() { s.closed = true; },
  };
  return s;
}
