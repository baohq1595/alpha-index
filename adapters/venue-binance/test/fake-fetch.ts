import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLogger } from '@alpha/core';
import type { FetchFn } from '../src/index.ts';

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
export const fixture = <T = any>(name: string): T => JSON.parse(readFileSync(join(DIR, name), 'utf8')) as T;
export const silent = createLogger({ level: 'silent' });

/** The time the fixtures were recorded (depth snapshot E): the forming bar of the kline fixtures is open at this time. */
export const RECORDED_AT: number = fixture('usdm-depth-BTCUSDT.json').E;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-mbx-used-weight-1m': '3', ...headers } });

const invalid = () => json({ code: -1121, msg: 'Invalid symbol.' }, 400);

export interface FakeFetch {
  fetch: FetchFn;
  calls: URL[];
}

/**
 * Serves the recorded fixtures with the venue's query semantics (startTime/endTime/limit on open time),
 * so pagination in the adapter runs as it would live. No network.
 */
export function fixtureFetch(kind: 'usdm' | 'spot', extra: { klines?: Record<string, unknown[][]>; globalLongShortAccountRatio?: Record<string, unknown[]> } = {}): FakeFetch {
  const calls: URL[] = [];
  const fetchFn: FetchFn = async (url) => {
    const u = new URL(url);
    calls.push(u);
    const q = u.searchParams;
    const sym = q.get('symbol') ?? '';
    const name = u.pathname.split('/').at(-1)!;
    const file = (n: string) => {
      try {
        return fixture(`${kind}-${n}.json`);
      } catch {
        return undefined;
      }
    };
    switch (name) {
      case 'exchangeInfo':
        return json(file('exchangeInfo'));
      case 'klines': {
        const rows = (extra.klines?.[`${sym}-${q.get('interval')}`] ?? file(`klines-${sym}-${q.get('interval')}`)) as unknown[][] | undefined;
        if (!rows) return invalid();
        const start = Number(q.get('startTime') ?? 0);
        const end = Number(q.get('endTime') ?? Number.MAX_SAFE_INTEGER);
        const limit = Number(q.get('limit') ?? 500);
        const inWindow = rows.filter((r) => (r[0] as number) >= start && (r[0] as number) <= end);
        // as the venue: with no time window the newest `limit` rows, else the first `limit` from the start
        return json(q.has('startTime') || q.has('endTime') ? inWindow.slice(0, limit) : inWindow.slice(-limit));
      }
      case 'depth': {
        const d = file(`depth-${sym}`);
        if (!d) return invalid();
        const limit = Number(q.get('limit') ?? 100);
        return json({ ...d, bids: d.bids.slice(0, limit), asks: d.asks.slice(0, limit) });
      }
      case 'fundingRate': {
        const rows = file(`fundingRate-${sym}`) as Array<{ fundingTime: number }> | undefined;
        if (!rows) return invalid();
        const start = Number(q.get('startTime') ?? 0);
        const end = Number(q.get('endTime') ?? Number.MAX_SAFE_INTEGER);
        return json(rows.filter((r) => r.fundingTime >= start && r.fundingTime <= end).slice(0, Number(q.get('limit') ?? 100)));
      }
      case 'fundingInfo':
        return json(file('fundingInfo'));
      case 'globalLongShortAccountRatio': {
        const rows = (extra.globalLongShortAccountRatio?.[sym] ?? file(`globalLongShortAccountRatio-${sym}`)) as Array<{ timestamp: number }> | undefined;
        if (!rows) return invalid();
        const start = Number(q.get('startTime') ?? 0);
        const end = Number(q.get('endTime') ?? Number.MAX_SAFE_INTEGER);
        // as the venue does: the newest `limit` rows of the window, oldest first
        return json(rows.filter((r) => r.timestamp >= start && r.timestamp <= end).slice(-Number(q.get('limit') ?? 30)));
      }
      case 'openInterest':
      case 'premiumIndex':
        return file(`${name}-${sym}`) ? json(file(`${name}-${sym}`)) : invalid();
      default:
        return json({ code: -1, msg: `no fixture for ${u.pathname}` }, 404);
    }
  };
  return { fetch: fetchFn, calls };
}
