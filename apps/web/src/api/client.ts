import { readStored, writeStored } from './storage';
import type { CandlesResponse, CommandInfo, DeskSummary, InboxMessage, JournalResponse, FamilyStatus, Health, LedgerResponse, PlaceResult, RadarCoin, RadarResponse, SignalItem, SnapshotResponse, Suggestion, TestnetStatus, TicketBody, TicketQuote, Timeframe, UniverseResponse } from './types';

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
    headers: { Accept: 'application/json', ...authHeaders(), ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...((init.headers as Record<string, string> | undefined) ?? {}) },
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

/** What `/api/vision/:instrument` returns (WP-36): the code-checked report, or why the image was declined. */
export interface ChartReadResponse { ok: boolean; text: string; check?: { flagged: number } }

export const api = {
  /** chart vision (WP-36): the file itself is the body; the server checks its type from its bytes */
  readChart: (instrument: string, file: File) =>
    apiGet<ChartReadResponse>(`/api/vision/${encodeURIComponent(instrument)}`, undefined, { method: 'POST', body: file, headers: { 'Content-Type': file.type || 'image/png' } }),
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
  testnet: (signal?: AbortSignal) => apiGet<TestnetStatus>('/api/testnet', signal),
  testnetRun: () => apiGet<{ startedAt: number }>('/api/testnet/run', undefined, { method: 'POST' }),
  testnetLog: (name: string, signal?: AbortSignal) => apiGet<{ name: string; text: string }>(`/api/testnet/logs/${encodeURIComponent(name)}`, signal),
  // trade ticket
  desk: (signal?: AbortSignal) => apiGet<DeskSummary>('/api/desk', signal),
  signals: (instrument: string, signal?: AbortSignal) => apiGet<{ signals: SignalItem[] }>(`/api/signals/${encodeURIComponent(instrument)}`, signal),
  suggest: (signalId: string) => apiGet<Suggestion>(`/api/ticket/suggest/${encodeURIComponent(signalId)}`),
  previewTicket: (t: TicketBody, signal?: AbortSignal) => apiGet<TicketQuote>('/api/ticket/preview', signal, { method: 'POST', body: JSON.stringify(t) }),
  /** a refusal (drift, risk engine) comes back as an ApiError with the server's message */
  placeTicket: (t: TicketBody, seenEntry?: string) =>
    apiGet<PlaceResult>('/api/ticket', undefined, { method: 'POST', body: JSON.stringify({ ...t, ...(seenEntry ? { seenEntry } : {}) }) }),
  closeTrade: (tradeId: string) => apiGet<{ ok: boolean; message: string }>(`/api/trades/${encodeURIComponent(tradeId)}/close`, undefined, { method: 'POST', body: '{}' }),
  // inbox, commands and journal: what Telegram shows and does
  inbox: (limit = 50, before?: number, signal?: AbortSignal) =>
    apiGet<{ messages: InboxMessage[] }>(`/api/inbox?limit=${limit}${before !== undefined ? `&before=${before}` : ''}`, signal),
  inboxPress: (id: number, data: string) => apiGet<{ ok: boolean; html: string }>(`/api/inbox/${id}/press`, undefined, { method: 'POST', body: JSON.stringify({ data }) }),
  commands: (signal?: AbortSignal) => apiGet<{ commands: CommandInfo[] }>('/api/commands', signal),
  command: (text: string) => apiGet<{ html: string | null }>('/api/command', undefined, { method: 'POST', body: JSON.stringify({ text }) }),
  journal: (days: number | 'all', signal?: AbortSignal) => apiGet<JournalResponse>(`/api/journal?days=${days}`, signal),
  // the attention radar
  radar: (signal?: AbortSignal) => apiGet<RadarResponse>('/api/radar', signal),
  radarCoin: (instrument: string, signal?: AbortSignal) => apiGet<RadarCoin>(`/api/radar/${encodeURIComponent(instrument)}`, signal),
  /** an authenticated image (an <img> cannot send the bearer token) as an object URL; revoke it when done */
  imageUrl: async (path: string, signal?: AbortSignal): Promise<string> => {
    const res = await fetch(BASE_URL + path, { headers: authHeaders(), ...(signal ? { signal } : {}) });
    if (!res.ok) throw new ApiError(res.status, `HTTP_${res.status}`, 'image failed');
    return URL.createObjectURL(await res.blob());
  },
};

export interface ChatMessage { role: 'user' | 'assistant'; content: string; ts: number }

/**
 * POST a chat question; the server streams the turn back as server-sent events on the same response (start, tool,
 * card, answer, error, done). EventSource cannot POST, so the stream is read by hand.
 */
export async function chatStream(
  body: { conversationId?: string; symbol?: string | null; text: string },
  onEvent: (event: string, data: Record<string, unknown>) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...authHeaders() },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  });
  if (!res.ok || !res.body) {
    if (res.status === 401) notifyUnauthorized();
    throw new ApiError(res.status, `HTTP_${res.status}`, res.statusText || 'chat request failed');
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1] ?? 'message';
      const data = /^data: (.*)$/m.exec(block)?.[1];
      onEvent(event, data ? (JSON.parse(data) as Record<string, unknown>) : {});
    }
  }
}

export const chatHistory = (conversationId: string, signal?: AbortSignal) =>
  apiGet<{ conversationId: string; messages: ChatMessage[] }>(`/api/chat/${encodeURIComponent(conversationId)}`, signal);
