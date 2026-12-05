import { createHash, timingSafeEqual } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { AppError, isTf, toCanonical, type Clock, type InstrumentId, type Logger } from '@alpha/core';
import type { MarketRepo, TradingRepo } from '@alpha/db';
import { canonicalJson, overlay, refMap, render, renderBrief, snapshot, type SnapshotSources, type View } from '@alpha/snapshot';
import type { SseHub } from './sse.ts';

export interface FeedHealth { venue: string; connected: boolean; lastEventAgeMs: number | null; stale: string[] }

export interface ServerDeps {
  mode: 'paper' | 'live';
  adminToken: string;
  clock: Clock;
  log: Logger;
  market: MarketRepo;
  trading: TradingRepo;
  snapshotSources: SnapshotSources;
  hub: SseHub;
  feeds(): FeedHealth[];
  analysisHealthy(): boolean;
  openTrades?(): number;
  /** job rows to show; default every row in the trading DB */
  jobs?(): Array<{ job: string; lastOkAt: number | null; lastError: string | null }>;
  /** the edge ledger (WP-18): family versions with their latest stats, and owner status changes */
  ledger?: {
    families(): unknown[];
    setStatus(version: string, to: string, reason: string): void;
  };
  /** built web app (apps/web/dist); served without auth, the API behind it needs the token */
  webDist?: string;
}

const MAX_CANDLES = 1_500;

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

const digest = (s: string): Buffer => createHash('sha256').update(s).digest();

/** Bearer ADMIN_TOKEN on every /api and /stream request; compared in constant time. */
function auth(token: string) {
  const want = digest(token);
  return (req: Request, _res: Response, next: NextFunction) => {
    const h = req.get('authorization') ?? '';
    const got = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!got || !timingSafeEqual(digest(got), want)) return next(new HttpError(401, 'UNAUTHORIZED', 'missing or invalid bearer token'));
    next();
  };
}

const instrumentParam = (req: Request): InstrumentId => {
  const id = String(req.params.instrument ?? '');
  if (!/^[^:\s]+:[^:\s]+$/.test(id)) throw new HttpError(400, 'BAD_INSTRUMENT', 'instrument must look like venue:SYMBOL');
  return id as InstrumentId;
};

const intQuery = (v: unknown, name: string): number | undefined => {
  if (v === undefined || v === '') return undefined;
  const x = Number(v);
  if (!Number.isSafeInteger(x) || x < 0) throw new HttpError(400, 'BAD_QUERY', `${name} must be epoch ms`);
  return x;
};

export function createApp(d: ServerDeps): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  const guard = auth(d.adminToken);

  app.get('/api/health', guard, (_req, res) => {
    const feeds = d.feeds();
    const analysis = { healthy: d.analysisHealthy() };
    const tradingState = d.trading.tradingState();
    res.json({
      ok: analysis.healthy && feeds.every((f) => f.connected && f.stale.length === 0),
      mode: d.mode, tradingState, now: d.clock.now(), feeds,
      jobs: (d.jobs?.() ?? d.trading.jobs()).map(({ job, lastOkAt, lastError }) => ({ job, lastOkAt, lastError })),
      analysis,
    });
  });

  app.get('/api/universe', guard, (_req, res) => {
    res.json({ universes: d.market.universesAt(d.clock.now()) });
  });

  app.get('/api/candles/:instrument', guard, (req, res) => {
    const id = instrumentParam(req);
    const tf = String(req.query.tf ?? '1h');
    if (!isTf(tf)) throw new HttpError(400, 'BAD_QUERY', `unknown tf ${tf}`);
    if (!d.market.instrument(id)) throw new HttpError(404, 'NOT_FOUND', `unknown instrument ${id}`);
    const now = d.clock.now();
    const from = intQuery(req.query.from, 'from');
    const to = intQuery(req.query.to, 'to') ?? now;
    const rows = from === undefined ? d.market.lastCandles(id, tf, 500, to) : d.market.candles(id, tf, from, to).slice(-MAX_CANDLES);
    res.json({
      instrument: id, tf,
      candles: rows.map((c) => ({ t: c.openTime, o: toCanonical(c.open), h: toCanonical(c.high), l: toCanonical(c.low), c: toCanonical(c.close), v: toCanonical(c.volume) })),
    });
  });

  app.get('/api/snapshot/:instrument', guard, (req, res) => {
    const id = instrumentParam(req);
    const view = String(req.query.view ?? 'plan') as View;
    if (!['plan', 'triage', 'brief'].includes(view)) throw new HttpError(400, 'BAD_QUERY', 'view must be plan, triage or brief');
    if (!d.market.instrument(id)) throw new HttpError(404, 'NOT_FOUND', `unknown instrument ${id}`);
    const t = d.clock.now();
    const s = snapshot(d.snapshotSources, id, t);
    const r = view === 'brief' ? renderBrief({ t, risk: s.risk, openTrades: d.openTrades?.() ?? 0, snapshots: [s] }) : render(s, view);
    // the chart draws exactly what the view prints (the plan view's for brief, which prints no levels)
    const o = overlay(s, view === 'triage' ? 'triage' : 'plan');
    res.json({
      snapshot: JSON.parse(canonicalJson(s)), rendered: r.text, hash: r.hash, renderVersion: r.renderVersion,
      overlay: JSON.parse(canonicalJson({ levels: o.levels, events: o.events })),
      refs: Object.fromEntries([...refMap(s)].sort(([a], [b]) => a.localeCompare(b))),
    });
  });

  app.get('/api/ledger/families', guard, (_req, res) => {
    if (!d.ledger) throw new HttpError(404, 'NOT_FOUND', 'no ledger in this mode');
    res.json({ families: d.ledger.families() });
  });

  app.post('/api/ledger/families/:id/status', guard, (req, res) => {
    if (!d.ledger) throw new HttpError(404, 'NOT_FOUND', 'no ledger in this mode');
    const body = (req.body ?? {}) as { to?: unknown; reason?: unknown };
    if (typeof body.to !== 'string' || typeof body.reason !== 'string' || !body.reason.trim()) throw new HttpError(400, 'BAD_BODY', 'body must be { to, reason }');
    try {
      d.ledger.setStatus(String(req.params.id), body.to, body.reason.trim());
    } catch (err) {
      // a refused move (gate not passed, a move the lifecycle does not allow, an unknown version) is the caller's problem
      const code = (err as { code?: unknown }).code;
      if (err instanceof Error && (typeof code === 'string' || /unknown family version/.test(err.message))) {
        throw new HttpError(409, typeof code === 'string' ? code : 'UNKNOWN_FAMILY', err instanceof AppError ? err.message.replace(`${code}: `, '') : err.message);
      }
      throw err;
    }
    res.json({ ok: true });
  });

  app.get('/stream', guard, (_req, res) => d.hub.attach(res));

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', 'no such endpoint')));

  if (d.webDist) {
    // hashed assets are immutable; index.html must never be cached or a rebuild does not reach the browser
    const noCache = (res: Response) => res.set('Cache-Control', 'no-cache');
    app.use(express.static(d.webDist, {
      index: 'index.html', maxAge: '1h',
      setHeaders: (res, path) => { if (path.endsWith('index.html')) noCache(res); },
    }));
    app.get(/^\/(?!api\/|stream|assets\/).*/, (_req, res) => { noCache(res); res.sendFile('index.html', { root: d.webDist }); });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ code: err.code, message: err.message });
    d.log.error({ err }, 'http handler failed');
    res.status(500).json({ code: 'INTERNAL', message: 'internal error' });
  });
  return app;
}
