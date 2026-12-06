import WebSocket from 'ws';
import type { Logger } from '@alpha/core';
import { backoffDelay } from './stream/client.ts';
import type { SignedClient } from './signed.ts';
import type { WsLike } from './user-stream.ts';

export interface SpotUserStreamOptions {
  client: SignedClient;
  logger: Logger;
  /** WebSocket API URL, e.g. wss://ws-api.binance.com:443/ws-api/v3 (demo: wss://demo-ws-api.binance.com/ws-api/v3) */
  wsApi: string;
  wsFactory?: (url: string) => WsLike;
  /** reconnect before the venue's 24-hour cut (23 h) */
  maxConnectionMs?: number;
  /** a subscription not confirmed within this time is a failed connection (10 s) */
  subscribeTimeoutMs?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  random?: () => number;
  onMessage(m: unknown): void;
  /** connected = subscribed; a reconnect means events may have been missed: the owner runs a reconciliation */
  onStatus(connected: boolean, reason: string): void;
}

/**
 * Spot user-data stream on the WebSocket API (WP-34). Spot listenKeys ended on 2026-02-20, so the stream is a
 * subscription: connect, send `userDataStream.subscribe.signature` (works with HMAC keys; `session.logon` needs
 * Ed25519), then events arrive as `{subscriptionId, event}`. Reconnect with backoff, a planned reconnect at 23 h, and
 * a reconnect on `serverShutdown` or `eventStreamTerminated`. The key and signature are never logged.
 */
export class SpotUserStream {
  private ws: WsLike | undefined;
  private running = false;
  private connected = false;
  private attempt = 0;
  private reconnectTimer: NodeJS.Timeout | undefined;
  private reqSeq = 0;

  constructor(private readonly o: SpotUserStreamOptions) {}

  get isConnected(): boolean {
    return this.connected;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.connect();
  }

  stop(): void {
    this.running = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const ws = this.ws;
    this.ws = undefined;
    ws?.close();
    this.setConnected(false, 'stopped');
  }

  private connect(): void {
    if (!this.running) return;
    const ws = (this.o.wsFactory ?? ((u: string) => new WebSocket(u) as unknown as WsLike))(this.o.wsApi);
    this.ws = ws;
    let planned: NodeJS.Timeout | undefined;
    let subTimer: NodeJS.Timeout | undefined;
    const subId = `sub-${++this.reqSeq}`;
    ws.on('open', () => {
      if (this.ws !== ws) return;
      (ws as unknown as { send(d: string): void }).send(JSON.stringify({ id: subId, method: 'userDataStream.subscribe.signature', params: this.o.client.wsSigned() }));
      subTimer = setTimeout(() => { if (this.ws === ws && !this.connected) this.reconnect('subscribe timeout', 0); }, this.o.subscribeTimeoutMs ?? 10_000);
    });
    ws.on('message', (data) => {
      if (this.ws !== ws) return;
      let m: { id?: string; status?: number; error?: { code?: number; msg?: string }; event?: { e?: string } };
      try {
        m = JSON.parse(String(data)) as typeof m;
      } catch {
        return;
      }
      if (m.id === subId) {
        if (subTimer) clearTimeout(subTimer);
        if (m.status === 200) {
          this.attempt = 0;
          this.setConnected(true, 'subscribed');
          planned = setTimeout(() => this.reconnect('24h limit', 0), this.o.maxConnectionMs ?? 23 * 3_600_000);
        } else {
          this.o.logger.warn({ stream: 'user', status: m.status, code: m.error?.code, msg: m.error?.msg }, 'user stream subscribe refused');
          this.reconnect('subscribe refused', backoffDelay(this.attempt++, this.o.backoffBaseMs ?? 500, this.o.backoffMaxMs ?? 30_000, this.o.random ?? Math.random));
        }
        return;
      }
      const e = m.event;
      if (!e) return;
      if (e.e === 'serverShutdown' || e.e === 'eventStreamTerminated') {
        this.reconnect(e.e, 0);
        return;
      }
      this.o.onMessage(e);
    });
    ws.on('error', (err) => this.o.logger.warn({ stream: 'user', err: err.message }, 'user stream error'));
    ws.on('close', () => {
      if (planned) clearTimeout(planned);
      if (subTimer) clearTimeout(subTimer);
      if (this.ws !== ws) return;
      this.ws = undefined;
      this.setConnected(false, 'closed');
      this.scheduleReconnect();
    });
  }

  private reconnect(reason: string, delayMs: number): void {
    const ws = this.ws;
    this.ws = undefined;
    ws?.close();
    this.setConnected(false, reason);
    if (!this.running) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.connect(), delayMs);
  }

  private scheduleReconnect(): void {
    if (!this.running) return;
    const d = backoffDelay(this.attempt++, this.o.backoffBaseMs ?? 500, this.o.backoffMaxMs ?? 30_000, this.o.random ?? Math.random);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.connect(), d);
  }

  private setConnected(c: boolean, reason: string): void {
    if (this.connected === c) return;
    this.connected = c;
    this.o.logger.info({ stream: 'user', connected: c, reason }, 'user stream');
    this.o.onStatus(c, reason);
  }
}
