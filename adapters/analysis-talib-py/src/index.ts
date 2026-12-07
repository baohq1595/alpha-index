// AnalysisEngine adapter 'analysis-talib-py': spawns apps/analysis-worker (TA-Lib, smartmoneyconcepts, marketprofile)
// and talks JSON lines over stdin/stdout. One request in flight at a time, 5 s per request, restart with backoff.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  ATTENTION_FEATURE_KEYS, D, STRUCTURE_KINDS, toCanonical,
  type AnalysisEngine, type AnalysisFrame, type AnalysisRequest, type AnalysisResult, type AttentionFeatures, type AttentionRequest,
  type AttentionResult, type Bar, type InstrumentId,
  type StructureEvent, type StructureKind, type Tf,
} from '@alpha/core';

export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const DEFAULT_COMMAND = ['uv', 'run', '--frozen', '--project', 'apps/analysis-worker', 'worker'];

export interface TalibPyOptions {
  /** argv of the worker; default `uv run --frozen --project apps/analysis-worker worker`. */
  command?: string[];
  /** working directory of the worker; default the repo root. */
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** a request that takes longer than this fails and the worker is restarted (design: 5 s). */
  timeoutMs?: number;
  /** how long a newly spawned worker may take to answer its first ping (uv env check + imports). */
  startTimeoutMs?: number;
  /** restart backoff: initial, doubled per consecutive failure, capped. */
  backoffMs?: { initial: number; max: number };
  onDown?: (reason: string) => void;
  onUp?: () => void;
  /** worker stderr lines (library warnings); default: dropped. */
  onStderr?: (line: string) => void;
}

interface WireEvent {
  id: string; instrument: string; tf: string; kind: string; drawnAt: number; finalAt: number;
  price: string; top?: string; bottom?: string;
}
interface WireResult {
  frame: { instrument: string; tf: string; closeTime: number; version: string; values: Record<string, number | null>; structure: string; warm: boolean };
  events: WireEvent[];
  patterns: string[];
}
interface Response { id: number | null; ok: boolean; result?: unknown; error?: string }

interface Job {
  id: number;
  line: string;
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  queueTimer?: NodeJS.Timeout;
}

export class WorkerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkerError';
  }
}

const STRUCTURES = new Set(['up', 'down', 'range', 'unknown']);
const KINDS = new Set<string>(STRUCTURE_KINDS);

export function barToWire(b: Bar): Record<string, string | number> {
  return {
    openTime: b.openTime, closeTime: b.closeTime,
    open: toCanonical(b.open), high: toCanonical(b.high), low: toCanonical(b.low), close: toCanonical(b.close),
    volume: toCanonical(b.volume), quoteVolume: toCanonical(b.quoteVolume),
  };
}

/** A bar for the radar op: the analysis fields plus taker-buy quote volume and the trade count when known. */
export function attentionBarToWire(b: Bar): Record<string, string | number> {
  return {
    ...barToWire(b),
    ...(b.takerBuyQuote ? { takerBuyQuote: toCanonical(b.takerBuyQuote) } : {}),
    ...(b.trades !== undefined ? { trades: b.trades } : {}),
  };
}

export function attentionFromWire(r: unknown, req: AttentionRequest): AttentionResult {
  const o = r as { version?: unknown; closeTime?: unknown; features?: Record<string, unknown> };
  if (!o || o.version !== req.version || typeof o.closeTime !== 'number' || !o.features || typeof o.features !== 'object') {
    throw new WorkerError('malformed attention result');
  }
  const features = {} as AttentionFeatures;
  for (const k of ATTENTION_FEATURE_KEYS) {
    const v = o.features[k];
    if (v !== null && (typeof v !== 'number' || !Number.isFinite(v))) throw new WorkerError(`attention feature ${k} is not a number or null`);
    features[k] = v;
  }
  const last = req.bars.at(-1);
  if (last && o.closeTime !== last.closeTime) throw new WorkerError(`attention closeTime ${o.closeTime} is not the last bar's ${last.closeTime}`);
  return { version: o.version, closeTime: o.closeTime, features };
}

/** Wire result -> port types, with a shape check (a malformed answer is an error, never a silent default). */
export function resultFromWire(r: unknown, req: AnalysisRequest): AnalysisResult {
  const w = r as WireResult;
  if (!w || typeof w !== 'object' || !w.frame || !Array.isArray(w.events) || !Array.isArray(w.patterns)) {
    throw new WorkerError('malformed worker result');
  }
  const f = w.frame;
  if (f.instrument !== req.instrument || f.tf !== req.tf || f.version !== req.version) throw new WorkerError('worker answered a different request');
  if (!STRUCTURES.has(f.structure) || typeof f.warm !== 'boolean' || typeof f.closeTime !== 'number') throw new WorkerError('malformed frame');
  const values: Record<string, number | null> = {};
  for (const [k, v] of Object.entries(f.values ?? {})) {
    if (v !== null && (typeof v !== 'number' || !Number.isFinite(v))) throw new WorkerError(`frame value ${k} is not a number`);
    values[k] = v;
  }
  const frame: AnalysisFrame = {
    instrument: f.instrument as InstrumentId, tf: f.tf as Tf, closeTime: f.closeTime, version: f.version,
    values, structure: f.structure as AnalysisFrame['structure'], warm: f.warm,
  };
  const events: StructureEvent[] = w.events.map((e) => {
    if (!KINDS.has(e.kind)) throw new WorkerError(`unknown event kind ${e.kind}`);
    if (!/^E[0-9a-f]{12}$/.test(e.id)) throw new WorkerError(`bad event id ${e.id}`);
    return {
      id: e.id, instrument: e.instrument as InstrumentId, tf: e.tf as Tf, kind: e.kind as StructureKind,
      drawnAt: e.drawnAt, finalAt: e.finalAt, price: D(e.price),
      ...(e.top !== undefined ? { top: D(e.top) } : {}),
      ...(e.bottom !== undefined ? { bottom: D(e.bottom) } : {}),
    };
  });
  return { frame, events, patterns: w.patterns.map(String) };
}

export class TalibPyEngine implements AnalysisEngine {
  readonly id = 'analysis-talib-py';
  private readonly command: string[];
  private readonly cwd: string;
  private readonly timeoutMs: number;
  private readonly startTimeoutMs: number;
  private readonly backoff: { initial: number; max: number };
  private child: ChildProcessWithoutNullStreams | null = null;
  private buf = '';
  private nextId = 1;
  private queue: Job[] = [];
  private inFlight: { job: Job; timer: NodeJS.Timeout } | null = null;
  private failures = 0;
  private restartTimer: NodeJS.Timeout | null = null;
  private startTimer: NodeJS.Timeout | null = null;
  private closed = false;
  private up = false;
  private spawnSeq = 0;
  private versionsCache: Promise<{ versions: Record<string, string>; spec: unknown }> | null = null;

  constructor(private readonly o: TalibPyOptions = {}) {
    this.command = o.command ?? DEFAULT_COMMAND;
    this.cwd = o.cwd ?? REPO_ROOT;
    this.timeoutMs = o.timeoutMs ?? 5_000;
    this.startTimeoutMs = o.startTimeoutMs ?? 60_000;
    this.backoff = o.backoffMs ?? { initial: 250, max: 10_000 };
    this.start();
  }

  /** True while a worker process is up and answering. The server marks analysis STALE while false. */
  get healthy(): boolean {
    return this.up;
  }

  /** pid of the spawned process (tests). */
  get pid(): number | undefined {
    return this.child?.pid;
  }

  async compute(req: AnalysisRequest): Promise<AnalysisResult> {
    const msg = { op: 'compute', instrument: req.instrument, tf: req.tf, version: req.version, bars: req.bars.map(barToWire) };
    const r = await this.call(msg);
    return resultFromWire(r, req);
  }

  async attention(req: AttentionRequest): Promise<AttentionResult> {
    const r = await this.call({ op: 'attention', instrument: req.instrument, tf: req.tf, version: req.version, bars: req.bars.map(attentionBarToWire) });
    return attentionFromWire(r, req);
  }

  async versions(): Promise<Record<string, string>> {
    return (await this.describe()).versions;
  }

  /** The worker's frozen parameter spec for the analysis version (stored in analysis_versions.spec_json). */
  async spec(): Promise<unknown> {
    return (await this.describe()).spec;
  }

  async ping(): Promise<void> {
    await this.call({ op: 'ping' });
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    if (this.startTimer) clearTimeout(this.startTimer);
    this.failAll(new WorkerError('analysis engine closed'));
    const c = this.child;
    this.child = null;
    this.setUp(false, 'closed');
    if (!c || c.exitCode !== null || c.signalCode !== null) return;
    await new Promise<void>((resolve) => {
      const kill = setTimeout(() => c.kill('SIGKILL'), 2_000);
      c.once('exit', () => {
        clearTimeout(kill);
        resolve();
      });
      c.stdin.end(); // EOF: the worker exits after the current line
      setTimeout(() => c.kill('SIGTERM'), 500).unref();
    });
  }

  // ---------------------------------------------------------------- internals

  private describe(): Promise<{ versions: Record<string, string>; spec: unknown }> {
    this.versionsCache ??= this.call({ op: 'versions' }).then((r) => r as { versions: Record<string, string>; spec: unknown });
    this.versionsCache.catch(() => (this.versionsCache = null));
    return this.versionsCache;
  }

  private call(msg: Record<string, unknown>): Promise<unknown> {
    if (this.closed) return Promise.reject(new WorkerError('analysis engine closed'));
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const job: Job = { id, line: JSON.stringify({ id, ...msg }) + '\n', resolve, reject };
      // a request waiting for a worker that does not come up fails too, so callers never hang
      job.queueTimer = setTimeout(() => {
        const i = this.queue.indexOf(job);
        if (i >= 0) {
          this.queue.splice(i, 1);
          reject(new WorkerError('analysis worker is down'));
        }
      }, this.startTimeoutMs + this.timeoutMs);
      this.queue.push(job);
      this.pump();
    });
  }

  private pump(): void {
    if (!this.up || this.inFlight || !this.child) return;
    const job = this.queue.shift();
    if (!job) return;
    if (job.queueTimer) clearTimeout(job.queueTimer);
    const timer = setTimeout(() => {
      if (this.inFlight?.job !== job) return;
      this.inFlight = null;
      job.reject(new WorkerError(`analysis request timed out after ${this.timeoutMs} ms`));
      this.restart('request timeout');
    }, this.timeoutMs);
    this.inFlight = { job, timer };
    this.child.stdin.write(job.line);
  }

  private start(): void {
    if (this.closed) return;
    const seq = ++this.spawnSeq;
    const [cmd, ...args] = this.command;
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(cmd!, args, { cwd: this.cwd, env: this.o.env ?? process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) {
      this.onExit(seq, `spawn failed: ${(e as Error).message}`);
      return;
    }
    this.child = child;
    this.buf = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => seq === this.spawnSeq && this.onData(chunk));
    let errBuf = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      errBuf += chunk;
      let i: number;
      while ((i = errBuf.indexOf('\n')) >= 0) {
        this.o.onStderr?.(errBuf.slice(0, i));
        errBuf = errBuf.slice(i + 1);
      }
    });
    child.stdin.on('error', () => undefined); // EPIPE after a crash is handled by 'exit'
    child.on('error', (e) => this.onExit(seq, `worker error: ${e.message}`));
    child.on('exit', (code, signal) => this.onExit(seq, `worker exited (code ${code}, signal ${signal})`));

    // the first ping marks the worker up; it may take a while (uv checks the env, Python imports pandas)
    const pingId = this.nextId++;
    this.startTimer = setTimeout(() => this.restart('worker did not start in time'), this.startTimeoutMs);
    this.pendingPing = pingId;
    child.stdin.write(JSON.stringify({ id: pingId, op: 'ping' }) + '\n');
  }

  private pendingPing: number | null = null;

  private onData(chunk: string): void {
    this.buf += chunk;
    let i: number;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 1);
      if (line.trim()) this.onLine(line);
    }
  }

  private onLine(line: string): void {
    let msg: Response;
    try {
      msg = JSON.parse(line) as Response;
    } catch {
      this.restart(`worker wrote a non-JSON line: ${line.slice(0, 80)}`);
      return;
    }
    if (msg.id !== null && msg.id === this.pendingPing) {
      this.pendingPing = null;
      if (this.startTimer) clearTimeout(this.startTimer);
      this.startTimer = null;
      this.failures = 0;
      this.setUp(true);
      this.pump();
      return;
    }
    const f = this.inFlight;
    if (!f || f.job.id !== msg.id) return; // a late answer to a request that already timed out
    clearTimeout(f.timer);
    this.inFlight = null;
    if (msg.ok) f.job.resolve(msg.result);
    else f.job.reject(new WorkerError(msg.error ?? 'worker error'));
    this.pump();
  }

  /** Kill the current worker; its exit triggers the restart. */
  private restart(reason: string): void {
    const c = this.child;
    if (!c) return;
    this.onExit(this.spawnSeq, reason);
    c.stdin.destroy();
    c.stdout.destroy();
    c.kill('SIGKILL');
  }

  private onExit(seq: number, reason: string): void {
    if (seq !== this.spawnSeq) return; // an old process
    this.spawnSeq++; // ignore anything more from this process
    const c = this.child;
    this.child = null;
    if (c) {
      c.stdin.destroy(); // a grandchild still reading our pipe (uv -> python) sees EOF and exits
      c.stdout.destroy();
    }
    if (this.startTimer) clearTimeout(this.startTimer);
    this.startTimer = null;
    this.pendingPing = null;
    if (this.inFlight) {
      clearTimeout(this.inFlight.timer);
      this.inFlight.job.reject(new WorkerError(`analysis request failed: ${reason}`));
      this.inFlight = null;
    }
    this.setUp(false, reason);
    if (this.closed) return;
    const delay = Math.min(this.backoff.max, this.backoff.initial * 2 ** this.failures);
    this.failures++;
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.start();
    }, delay);
  }

  private setUp(up: boolean, reason = ''): void {
    if (up === this.up) return;
    this.up = up;
    if (up) this.o.onUp?.();
    else this.o.onDown?.(reason);
  }

  private failAll(e: Error): void {
    for (const j of this.queue.splice(0)) {
      if (j.queueTimer) clearTimeout(j.queueTimer);
      j.reject(e);
    }
    if (this.inFlight) {
      clearTimeout(this.inFlight.timer);
      this.inFlight.job.reject(e);
      this.inFlight = null;
    }
  }
}
