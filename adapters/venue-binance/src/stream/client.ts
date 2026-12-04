import WebSocket from 'ws';
import type { Logger } from '@alpha/core';

export type WsFactory = (url: string) => WebSocket;

export interface StreamTuning {
  backoffBaseMs: number; // first reconnect delay (before jitter)
  backoffMaxMs: number;
  pingIntervalMs: number; // we ping; no pong within pongTimeoutMs -> terminate and reconnect
  pongTimeoutMs: number;
  subscribeBatch: number; // stream names per SUBSCRIBE message
  messageGapMs: number; // spacing between control messages (venue caps incoming messages per second)
}

export const DEFAULT_TUNING: StreamTuning = {
  backoffBaseMs: 500,
  backoffMaxMs: 30_000,
  pingIntervalMs: 30_000,
  pongTimeoutMs: 10_000,
  subscribeBatch: 100,
  messageGapMs: 250,
};

export interface StreamClientOptions {
  url: string;
  label: string; // venue/route, for logs
  logger: Logger;
  tuning: StreamTuning;
  wsFactory?: WsFactory;
  random?: () => number;
  onMessage: (stream: string, data: unknown) => void;
  onStatus: (connected: boolean, reason: string) => void;
}

/** Exponential backoff with equal jitter: half fixed, half random. */
export function backoffDelay(attempt: number, baseMs: number, maxMs: number, random: () => number): number {
  const d = Math.min(maxMs, baseMs * 2 ** attempt);
  return Math.round(d / 2 + random() * (d / 2));
}

/**
 * One combined-stream connection. Keeps the set of stream names, subscribes them on every (re)connect,
 * reconnects with backoff + jitter, and pings to detect half-open sockets. The `ws` library answers server pings.
 */
export class StreamClient {
  private readonly names = new Set<string>();
  private ws: WebSocket | undefined;
  private running = false;
  private connected = false;
  private attempt = 0;
  private nextId = 1;
  private reconnectTimer: NodeJS.Timeout | undefined;
  private pingTimer: NodeJS.Timeout | undefined;
  private pongTimer: NodeJS.Timeout | undefined;
  private readonly outbox: string[] = [];
  private flushTimer: NodeJS.Timeout | undefined;

  constructor(private readonly o: StreamClientOptions) {}

  get isConnected(): boolean {
    return this.connected;
  }

  get streams(): string[] {
    return [...this.names];
  }

  add(names: string[]): void {
    const fresh = names.filter((n) => !this.names.has(n));
    for (const n of fresh) this.names.add(n);
    if (!this.running) this.start();
    else if (this.connected && fresh.length) this.control('SUBSCRIBE', fresh);
  }

  remove(names: string[]): void {
    const gone = names.filter((n) => this.names.delete(n));
    if (this.names.size === 0) this.stop();
    else if (this.connected && gone.length) this.control('UNSUBSCRIBE', gone);
  }

  stop(): void {
    this.running = false;
    clearTimeout(this.reconnectTimer);
    clearTimeout(this.flushTimer);
    this.outbox.length = 0;
    this.stopPing();
    const ws = this.ws;
    this.ws = undefined;
    if (ws) ws.terminate();
    if (this.connected) {
      this.connected = false;
      this.o.onStatus(false, 'stopped');
    }
  }

  private start(): void {
    this.running = true;
    this.connect();
  }

  private connect(): void {
    if (!this.running) return;
    const ws = this.o.wsFactory ? this.o.wsFactory(this.o.url) : new WebSocket(this.o.url);
    this.ws = ws;
    ws.on('open', () => {
      if (this.ws !== ws) return;
      this.connected = true;
      this.o.logger.info({ stream: this.o.label, names: this.names.size }, 'stream connected');
      this.o.onStatus(true, 'connected');
      if (this.names.size) this.control('SUBSCRIBE', [...this.names]);
      this.startPing(ws);
    });
    ws.on('message', (raw: WebSocket.RawData) => {
      if (this.ws !== ws) return;
      this.attempt = 0; // the venue answers: the connection is healthy, so reset the backoff
      let msg: { stream?: string; data?: unknown; id?: number; error?: unknown };
      try {
        msg = JSON.parse(raw.toString()) as typeof msg;
      } catch {
        return;
      }
      if (typeof msg.stream === 'string') this.o.onMessage(msg.stream, msg.data);
      else if (msg.error) this.o.logger.warn({ stream: this.o.label, error: msg.error, id: msg.id }, 'stream control error');
    });
    ws.on('pong', () => {
      clearTimeout(this.pongTimer);
      this.pongTimer = undefined;
    });
    ws.on('error', (err: Error) => {
      this.o.logger.warn({ stream: this.o.label, err: err.message }, 'stream error');
    });
    ws.on('close', (code: number, reason: Buffer) => {
      if (this.ws !== ws) return;
      this.ws = undefined;
      this.stopPing();
      clearTimeout(this.flushTimer);
      this.outbox.length = 0;
      const why = `closed ${code}${reason.length ? ` ${reason.toString()}` : ''}`;
      if (this.connected) {
        this.connected = false;
        this.o.logger.warn({ stream: this.o.label, reason: why }, 'stream disconnected');
        this.o.onStatus(false, why);
      }
      this.scheduleReconnect();
    });
  }

  private scheduleReconnect(): void {
    if (!this.running) return;
    const t = this.o.tuning;
    const delay = backoffDelay(this.attempt++, t.backoffBaseMs, t.backoffMaxMs, this.o.random ?? Math.random);
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  private startPing(ws: WebSocket): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (this.pongTimer) return; // still waiting for the last pong
      this.pongTimer = setTimeout(() => {
        this.o.logger.warn({ stream: this.o.label }, 'no pong: terminating stream');
        ws.terminate();
      }, this.o.tuning.pongTimeoutMs);
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }, this.o.tuning.pingIntervalMs);
  }

  private stopPing(): void {
    clearInterval(this.pingTimer);
    clearTimeout(this.pongTimer);
    this.pingTimer = undefined;
    this.pongTimer = undefined;
  }

  private control(method: 'SUBSCRIBE' | 'UNSUBSCRIBE', names: string[]): void {
    const n = this.o.tuning.subscribeBatch;
    for (let k = 0; k < names.length; k += n)
      this.outbox.push(JSON.stringify({ method, params: names.slice(k, k + n), id: this.nextId++ }));
    this.flush();
  }

  private flush(): void {
    if (this.flushTimer) return;
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (this.o.tuning.messageGapMs <= 0) {
      while (this.outbox.length) ws.send(this.outbox.shift()!);
      return;
    }
    const msg = this.outbox.shift();
    if (msg === undefined) return;
    ws.send(msg);
    if (this.outbox.length)
      this.flushTimer = setTimeout(() => {
        this.flushTimer = undefined;
        this.flush();
      }, this.o.tuning.messageGapMs);
  }
}
