import type { Response } from 'express';
import type { Clock } from '@alpha/core';

export interface PriceTick { instrument: string; price: string; ts: number }

/**
 * Server-sent events hub for /stream. Prices are batched: the latest price per instrument
 * is flushed once per second as one `price` event. A `: ping` comment every 15 s keeps proxies open.
 */
export class SseHub {
  private readonly clients = new Set<Response>();
  private pending = new Map<string, PriceTick>();
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly clock: Clock, private readonly opts = { flushMs: 1_000, pingMs: 15_000 }) {}

  start(): void {
    this.timers.push(setInterval(() => this.flush(), this.opts.flushMs), setInterval(() => this.ping(), this.opts.pingMs));
    for (const t of this.timers) t.unref();
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    for (const c of this.clients) c.end();
    this.clients.clear();
  }

  attach(res: Response): void {
    res.status(200).set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    this.clients.add(res);
    res.on('close', () => this.clients.delete(res));
    write(res, 'hello', { now: this.clock.now() });
  }

  get size(): number { return this.clients.size; }

  price(tick: PriceTick): void { this.pending.set(tick.instrument, tick); }

  /** Send now (status, trade and risk events are not batched). */
  emit(event: string, data: unknown): void {
    for (const c of this.clients) write(c, event, data);
  }

  flush(): void {
    if (this.pending.size === 0) return;
    const batch = [...this.pending.values()].sort((a, b) => a.instrument.localeCompare(b.instrument));
    this.pending = new Map();
    this.emit('price', batch);
  }

  private ping(): void {
    for (const c of this.clients) c.write(': ping\n\n');
  }
}

function write(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
