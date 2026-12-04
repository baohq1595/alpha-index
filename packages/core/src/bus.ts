import { EventEmitter } from 'node:events';

/** In-memory event bus with typed topics (design: Processes, schedules and event flow). */
export class TypedBus<Topics extends Record<string, unknown>> {
  private readonly ee = new EventEmitter({ captureRejections: true });
  constructor() {
    this.ee.setMaxListeners(100);
  }
  on<K extends keyof Topics & string>(topic: K, fn: (payload: Topics[K]) => void): () => void {
    this.ee.on(topic, fn as (p: unknown) => void);
    return () => this.ee.off(topic, fn as (p: unknown) => void);
  }
  emit<K extends keyof Topics & string>(topic: K, payload: Topics[K]): void {
    this.ee.emit(topic, payload);
  }
}
