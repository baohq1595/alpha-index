import WebSocket from 'ws';
import type { Logger } from '@alpha/core';
import { backoffDelay } from './stream/client.ts';
import { isBinanceCode, type SignedClient } from './signed.ts';

/** The part of a WebSocket the stream uses; `ws` fits it, and so does the test fake. */
export interface WsLike {
  on(event: 'open', cb: () => void): unknown;
  on(event: 'message', cb: (data: Buffer | string) => void): unknown;
  on(event: 'close', cb: (code: number, reason: Buffer) => void): unknown;
  on(event: 'error', cb: (err: Error) => void): unknown;
  close(): void;
  terminate?(): void;
}

export interface UserStreamOptions {
  client: SignedClient;
  logger: Logger;
  /** private WS base, e.g. wss://fstream.binance.com/private (user data moved there; legacy /ws stopped on 2026-04-23) */
  wsBase: string;
  /** listenKey path (USDT-M: /fapi/v1/listenKey) */
  listenKeyPath?: string;
  wsFactory?: (url: string) => WsLike;
  /** keepalive PUT interval; the key lives 60 min (30 min) */
  keepaliveMs?: number;
  /** reconnect before the venue's 24-hour cut (23 h) */
  maxConnectionMs?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  random?: () => number;
  onMessage(m: unknown): void;
  /** connected / disconnected; a reconnect means events may have been missed: the owner runs a reconciliation */
  onStatus(connected: boolean, reason: string): void;
}

/**
 * USDT-M user-data stream (WP-29): POST a listenKey, connect `${wsBase}/ws/<key>`, PUT every 30 min, a new key on
 * -1125 or `listenKeyExpired`, reconnect with backoff, and a planned reconnect at 23 h. The key is never logged.
 */
export class UserDataStream {
  private ws: WsLike | undefined;
  private key: string | undefined;
  private running = false;
  private connected = false;
  private attempt = 0;
  private timers: NodeJS.Timeout[] = [];
  private reconnectTimer: NodeJS.Timeout | undefined;

  constructor(private readonly o: UserStreamOptions) {}

  get isConnected(): boolean {
    return this.connected;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.connect();
    this.timers.push(setInterval(() => void this.keepalive(), this.o.keepaliveMs ?? 30 * 60_000));
  }

  stop(): void {
    this.running = false;
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const ws = this.ws;
    this.ws = undefined;
    ws?.close();
    if (this.key) void this.o.client.call('DELETE', this.path, { listenKey: this.key }, { weight: 1, security: 'key', priority: 'order' }).catch(() => undefined);
    this.setConnected(false, 'stopped');
  }

  private get path(): string {
    return this.o.listenKeyPath ?? '/fapi/v1/listenKey';
  }

  private async newKey(): Promise<string> {
    const r = await this.o.client.call<{ listenKey: string }>('POST', this.path, {}, { weight: 1, security: 'key', priority: 'order' });
    this.key = r.listenKey;
    return r.listenKey;
  }

  private async keepalive(): Promise<void> {
    if (!this.running || !this.key) return;
    try {
      await this.o.client.call('PUT', this.path, { listenKey: this.key }, { weight: 1, security: 'key', priority: 'order' });
    } catch (e) {
      if (isBinanceCode(e, -1125)) {
        this.o.logger.warn({ stream: 'user' }, 'listenKey gone; new key and reconnect');
        this.key = undefined;
        this.reconnect('listen key expired', 0);
      } else {
        this.o.logger.warn({ stream: 'user', err: (e as Error).message }, 'listenKey keepalive failed');
      }
    }
  }

  private async connect(): Promise<void> {
    if (!this.running) return;
    let key: string;
    try {
      key = this.key ?? (await this.newKey());
    } catch (e) {
      this.o.logger.warn({ stream: 'user', err: (e as Error).message }, 'cannot get a listenKey');
      this.scheduleReconnect();
      return;
    }
    if (!this.running) return;
    const ws = (this.o.wsFactory ?? ((u: string) => new WebSocket(u) as unknown as WsLike))(`${this.o.wsBase}/ws/${key}`);
    this.ws = ws;
    let planned: NodeJS.Timeout | undefined;
    ws.on('open', () => {
      if (this.ws !== ws) return;
      this.attempt = 0;
      this.setConnected(true, 'open');
      planned = setTimeout(() => this.reconnect('24h limit', 0), this.o.maxConnectionMs ?? 23 * 3_600_000);
    });
    ws.on('message', (data) => {
      if (this.ws !== ws) return;
      let m: { e?: string };
      try {
        m = JSON.parse(String(data)) as { e?: string };
      } catch {
        return;
      }
      if (m.e === 'listenKeyExpired') {
        this.key = undefined;
        this.reconnect('listen key expired', 0);
        return;
      }
      this.o.onMessage(m);
    });
    ws.on('error', (err) => this.o.logger.warn({ stream: 'user', err: err.message }, 'user stream error'));
    ws.on('close', () => {
      if (planned) clearTimeout(planned);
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
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => void this.connect(), delayMs);
  }

  private scheduleReconnect(): void {
    if (!this.running) return;
    const d = backoffDelay(this.attempt++, this.o.backoffBaseMs ?? 500, this.o.backoffMaxMs ?? 30_000, this.o.random ?? Math.random);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => void this.connect(), d);
  }

  private setConnected(c: boolean, reason: string): void {
    if (this.connected === c) return;
    this.connected = c;
    this.o.logger.info({ stream: 'user', connected: c, reason }, 'user stream');
    this.o.onStatus(c, reason);
  }
}
