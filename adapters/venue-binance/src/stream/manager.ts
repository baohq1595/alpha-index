import type { Clock, Logger, MarketEvent, MarketTopic, Unsubscribe } from '@alpha/core';
import type { BinanceKind, StreamRoute } from '../config.ts';
import { StreamClient, type StreamTuning, type WsFactory } from './client.ts';
import { parseStream, topicStream } from './topics.ts';

type Handler = (e: MarketEvent) => void;

export interface StreamManagerOptions {
  venue: string;
  kind: BinanceKind;
  urls: Record<StreamRoute, string>;
  clock: Clock;
  logger: Logger;
  tuning: StreamTuning;
  wsFactory?: WsFactory;
  random?: () => number;
}

/**
 * Shares one connection per route between all subscribers. Each subscriber gets the events of its own
 * stream names plus {kind:'status'} events of the routes it uses. Routes with the same URL share a client.
 */
export class StreamManager {
  private readonly clients = new Map<string, StreamClient>(); // by URL
  private readonly handlers = new Map<string, Set<Handler>>(); // stream name -> handlers
  private readonly urlOf = new Map<string, string>(); // stream name -> URL

  constructor(private readonly o: StreamManagerOptions) {}

  subscribe(topics: MarketTopic[], onEvent: Handler): Unsubscribe {
    const refs = topics.map((t) => topicStream(this.o.kind, t));
    const byUrl = new Map<string, string[]>();
    for (const r of refs) {
      const url = this.o.urls[r.route];
      this.urlOf.set(r.name, url);
      let set = this.handlers.get(r.name);
      if (!set) this.handlers.set(r.name, (set = new Set()));
      set.add(onEvent);
      byUrl.set(url, [...(byUrl.get(url) ?? []), r.name]);
    }
    for (const [url, names] of byUrl) this.client(url).add(names);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const drop = new Map<string, string[]>();
      for (const r of refs) {
        const set = this.handlers.get(r.name);
        if (!set) continue;
        set.delete(onEvent);
        if (set.size === 0) {
          this.handlers.delete(r.name);
          const url = this.urlOf.get(r.name)!;
          drop.set(url, [...(drop.get(url) ?? []), r.name]);
        }
      }
      for (const [url, names] of drop) this.clients.get(url)?.remove(names);
    };
  }

  /** For tests and health: connection state per URL. */
  status(): Array<{ url: string; connected: boolean; streams: string[] }> {
    return [...this.clients].map(([url, c]) => ({ url, connected: c.isConnected, streams: c.streams }));
  }

  close(): void {
    for (const c of this.clients.values()) c.stop();
    this.clients.clear();
    this.handlers.clear();
  }

  private client(url: string): StreamClient {
    let c = this.clients.get(url);
    if (c) return c;
    c = new StreamClient({
      url,
      label: `${this.o.venue} ${url}`,
      logger: this.o.logger,
      tuning: this.o.tuning,
      ...(this.o.wsFactory ? { wsFactory: this.o.wsFactory } : {}),
      ...(this.o.random ? { random: this.o.random } : {}),
      onMessage: (stream, data) => this.dispatch(stream, data),
      onStatus: (connected, reason) => this.status_(url, connected, reason),
    });
    this.clients.set(url, c);
    return c;
  }

  private dispatch(stream: string, data: unknown): void {
    const hs = this.handlers.get(stream);
    if (!hs?.size) return;
    let events: MarketEvent[];
    try {
      events = parseStream(this.o.venue, stream, data, this.o.clock.now());
    } catch (err) {
      this.o.logger.warn({ venue: this.o.venue, stream, err: (err as Error).message }, 'unparseable stream message');
      return;
    }
    for (const e of events) for (const h of hs) h(e);
  }

  private status_(url: string, connected: boolean, reason: string): void {
    const hs = new Set<Handler>();
    for (const [name, set] of this.handlers) if (this.urlOf.get(name) === url) for (const h of set) hs.add(h);
    const e: MarketEvent = { kind: 'status', connected, reason: `${url}: ${reason}`, ts: this.o.clock.now() };
    for (const h of hs) h(e);
  }
}
