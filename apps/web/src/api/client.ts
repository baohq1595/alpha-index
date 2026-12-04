import { readStored, writeStored } from './storage';
import type { CandlesResponse, FamilyStatus, Health, LedgerResponse, SnapshotResponse, Timeframe, UniverseResponse } from './types';

const TOKEN_KEY = 'alpha.token';

export function getToken(): string | null {
  return readStored(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  writeStored(TOKEN_KEY, token);
}

export function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Called on any 401 so the app can drop the token and show the login form. */
let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  onUnauthorized = fn;
}
export function notifyUnauthorized(): void {
  onUnauthorized?.();
}

// Same origin: the Vite dev server proxies /api and /stream; in production the server serves the app.
const BASE_URL = '';

async function apiGet<T>(path: string, signal?: AbortSignal, init: RequestInit = {}): Promise<T> {
  const res = await fetch(BASE_URL + path, {
    ...init,
    headers: { Accept: 'application/json', ...authHeaders(), ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) {
    let code = `HTTP_${res.status}`;
    let message = res.statusText || 'request failed';
    try {
      const body = (await res.json()) as { code?: string; message?: string };
      if (body.code) code = body.code;
      if (body.message) message = body.message;
    } catch {
      // non-JSON error body
    }
    if (res.status === 401) notifyUnauthorized();
    throw new ApiError(res.status, code, message);
  }
  return (await res.json()) as T;
}

export const api = {
  health: (signal?: AbortSignal) => apiGet<Health>('/api/health', signal),
  universe: (signal?: AbortSignal) => apiGet<UniverseResponse>('/api/universe', signal),
  candles: (instrument: string, tf: Timeframe, range: { from?: number; to?: number }, signal?: AbortSignal) => {
    const q = new URLSearchParams({ tf });
    if (range.from !== undefined) q.set('from', String(range.from));
    if (range.to !== undefined) q.set('to', String(range.to));
    return apiGet<CandlesResponse>(`/api/candles/${encodeURIComponent(instrument)}?${q}`, signal);
  },
  ledger: (signal?: AbortSignal) => apiGet<LedgerResponse>('/api/ledger/families', signal),
  setFamilyStatus: (version: string, to: FamilyStatus, reason: string) =>
    apiGet<{ ok: true }>(`/api/ledger/families/${encodeURIComponent(version)}/status`, undefined, { method: 'POST', body: JSON.stringify({ to, reason }) }),
  snapshot: (instrument: string, signal?: AbortSignal) =>
    apiGet<SnapshotResponse>(`/api/snapshot/${encodeURIComponent(instrument)}?view=plan`, signal),
};
